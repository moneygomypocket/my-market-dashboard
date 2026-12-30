"""Collect and validate one dataset before replacing its published snapshot."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from html.parser import HTMLParser
import json
import math
import os
from pathlib import Path
import re
import sys
import tempfile
import unicodedata
from urllib.parse import urlencode
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

DATA = Path(__file__).resolve().parents[1] / "site" / "data"
TAIPEI = ZoneInfo("Asia/Taipei")
FINMIND = "https://api.finmindtrade.com/api/v4/data"
CALENDAR = "https://www.twse.com.tw/rwd/zh/holidaySchedule/holidaySchedule"
LISTED = "https://www.twse.com.tw/rwd/zh/fund/BFI82U"
OTC = "https://www.tpex.org.tw/www/zh-tw/insti/summary"
BANK = "https://my.taishinbank.com.tw/AccWeb/AW2/"
CODES = ("USD", "CNY", "JPY", "HKD", "EUR")
INSTITUTIONS = ("Foreign_Investor", "Investment_Trust", "Dealer_self", "Dealer_Hedging")


def fetch(url, *, token=None, **params):
    if params:
        url += "?" + urlencode(params)
    headers = {"User-Agent": "my-market-dashboard/0.1"}
    if token:
        headers["Authorization"] = "Bearer " + token
    request = Request(url, headers=headers)
    with urlopen(request, timeout=25) as reply:
        contents = reply.read()
        encoding = reply.headers.get_content_charset()
    if not encoding:
        header = re.search(rb"charset\s*=\s*[\"']?([\w-]+)", contents[:4096], re.I)
        encoding = header[1].decode("ascii") if header else "utf-8-sig"
    return contents.decode(encoding)


def read_json(url, **params):
    return json.loads(fetch(url, **params))


def normalize(value):
    return unicodedata.normalize("NFKC", str(value)).replace("−", "-").strip()


def integer(value):
    value = re.sub(r"[,\s]", "", normalize(value))
    if re.fullmatch(r"[+-]?\d+", value):
        return int(value)
    raise ValueError("金額或張數格式無效")


def report_date(text):
    text = normalize(text)
    match = re.search(r"(?<!\d)(\d{2,4})(?:年|[./-])(\d{1,2})(?:月|[./-])(\d{1,2})(?!\d)", text)
    if not match:
        match = re.fullmatch(r"(\d{2,4})(\d{2})(\d{2})", text)
    if not match:
        raise ValueError("來源缺少有效日期")
    year, month, day = map(int, match.groups())
    return date(year + (1911 if len(match[1]) < 4 else 0), month, day)


def write_snapshot(name, payload):
    path = DATA / f"{name}.json"
    DATA.mkdir(parents=True, exist_ok=True)
    output = json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n"
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=DATA, delete=False) as temporary:
        temporary.write(output)
    Path(temporary.name).replace(path)


def previous(name):
    path = DATA / f"{name}.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def calendar(today):
    year = today.year
    saved = previous("calendar")
    if saved.get("year") == year and saved.get("checked") == today.isoformat():
        return saved
    try:
        report = read_json(CALENDAR, date=f"{year}0101", response="json")
        rows = report["data"]
        if report.get("queryYear") != year or not rows:
            raise ValueError("交易行事曆年份不符")
        closed = {}
        for day, name, *_ in rows:
            if "交易日" in name and "無交易" not in name:
                continue
            closed[report_date(day).isoformat()] = name
        result = {"year": year, "checked": today.isoformat(), "closed": closed}
        write_snapshot("calendar", result)
        return result
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(f"交易行事曆暫時無法更新：{error}", file=sys.stderr)
        return saved if saved.get("year") == year else {}


def history(dataset, start, end, data_id=None):
    params = {"dataset": dataset, "start_date": start.isoformat(), "end_date": end.isoformat()}
    if data_id:
        params["data_id"] = data_id
    try:
        result = read_json(FINMIND, token=os.environ.get("FINMIND_TOKEN"), **params)
    except HTTPError as error:
        if error.code != 402:
            raise
        raise ValueError(f"FinMind 拒絕 {dataset} 查詢，請檢查額度或 FINMIND_TOKEN") from error
    if result.get("status") != 200 or not isinstance(result.get("data"), list):
        raise ValueError(f"FinMind 無法提供 {dataset} 資料")
    return result["data"]


def institutional_rows(records):
    by_date = {}
    for row in records:
        name = row["name"]
        if name not in INSTITUTIONS:
            continue
        day = report_date(row["date"]).isoformat()
        buy, sell = integer(row["buy"]), integer(row["sell"])
        if min(buy, sell) < 0:
            raise ValueError("法人買入或賣出金額無效")
        by_date.setdefault(day, {})[name] = buy - sell

    rows = []
    for day, group in sorted(by_date.items()):
        if not all(name in group for name in INSTITUTIONS):
            continue
        foreign, trust, dealer, hedge = (group[name] for name in INSTITUTIONS)
        rows.append({"date": day, "foreign": foreign, "trust": trust, "dealer": dealer + hedge})
    return rows


def margin_rows(records):
    fields = {"MarginPurchaseMoney": "margin", "ShortSale": "short"}
    by_date = {}
    for row in records:
        name = fields.get(row["name"])
        if not name:
            continue
        day = report_date(row["date"]).isoformat()
        current, prior = integer(row["TodayBalance"]), integer(row["YesBalance"])
        if min(current, prior) < 0:
            raise ValueError("融資融券餘額無效")
        item = by_date.setdefault(day, {"date": day})
        item[name] = current
        item[name + "Change"] = current - prior
    return [row for _, row in sorted(by_date.items()) if "margin" in row and "short" in row]


def index_rows(records):
    rows = {}
    for row in records:
        if row["stock_id"] != "TAIEX":
            continue
        values = {field: float(row[key]) for field, key in
                  (("open", "open"), ("high", "max"), ("low", "min"), ("close", "close"), ("change", "spread"))}
        if not all(math.isfinite(value) for value in values.values()):
            continue
        if not 0 < values["low"] <= min(values["open"], values["close"]):
            continue
        if values["high"] < max(values["open"], values["close"]):
            continue
        values["turnover"] = integer(row["Trading_money"])
        day = report_date(row["date"]).isoformat()
        rows[day] = {"date": day, **values}
    return list(rows.values())


def save_series(name, rows, start, today):
    saved = previous(name)
    if not rows:
        raise ValueError(f"{name} 無有效資料，已保留現有資料")
    first, last = start.isoformat(), today.isoformat()
    merged = {row["date"]: row for row in saved.get("rows", []) if first <= row["date"] <= last}
    latest = max(row["date"] for row in rows)
    if latest > last:
        raise ValueError(f"{name} 回傳未來交易日")
    merged.update((row["date"], row) for row in rows if first <= row["date"] <= last)
    if not merged:
        raise ValueError(f"{name} 缺少指定範圍資料")
    result = [merged[day] for day in sorted(merged)]
    if result != saved.get("rows"):
        write_snapshot(name, {"fetchedAt": datetime.now(TAIPEI).isoformat(), "rows": result})
    print(f"{name}: {len(result)} 筆，最新 {result[-1]['date']}")


class Tables(HTMLParser):
    def __init__(self, text):
        super().__init__(convert_charrefs=True)
        self.rows, self.text = [], []
        self.row = self.cell = None
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        if tag == "tr":
            self.row = []
        if tag in ("td", "th") and self.row is not None:
            self.cell = []

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self.cell is not None:
            self.row.append(normalize(" ".join(self.cell)))
            self.cell = None
        if tag == "tr" and self.row is not None:
            self.rows.append(self.row)
            self.row = self.cell = None

    def handle_data(self, text):
        self.text.append(text)
        if self.cell is not None:
            self.cell.append(text)


def market_totals(records):
    entries = {re.sub(r"\s+", "", normalize(name)).rstrip("*"): integer(value) for name, value in records}

    def get(pattern):
        return next((value for label, value in entries.items() if re.fullmatch(pattern, label)), None)

    foreign = get(r"(?:外資及陸資|外資)(?:\(不含(?:外資)?自營商\))?")
    trust = get("投信")
    dealer = get(r"自營商(?:合計)?")
    if dealer is None:
        own, hedge = get(r"自營商\(?自行買賣\)?"), get(r"自營商\(?避險\)?")
        if own is not None and hedge is not None:
            dealer = own + hedge
    total = get(r"(?:合計|總計|三大法人合計)")
    if None in (foreign, trust, dealer, total) or foreign + trust + dealer != total:
        raise ValueError("法人金額分類或合計不完整")
    return dict(foreign=foreign, trust=trust, dealer=dealer, total=total)


def listed_totals(today):
    result = read_json(LISTED, dayDate=today.strftime("%Y%m%d"), type="day", response="json")
    table = next((item for item in result.get("tables", []) if "三大法人買賣金額" in item.get("title", "")), result)
    day = report_date(table.get("title") or result["date"])
    net = next((i for i, field in enumerate(table["fields"]) if "買賣差額" in field or "買賣超" in field), None)
    if net is None:
        raise ValueError("上市法人報表缺少買賣超欄位")
    return day, market_totals((row[0], row[net]) for row in table["data"])


def otc_totals(today):
    report = Tables(fetch(OTC, type="Daily", prod="1", date=today.strftime("%Y/%m/%d"), id="", response="html"))
    for i, row in enumerate(report.rows):
        if len(row) == 4 and "買賣超" in row[3]:
            title = " ".join(" ".join(item) for item in report.rows[:i] if any("三大法人" in cell for cell in item))
            day = report_date(title)
            return day, market_totals((cells[0], cells[3]) for cells in report.rows[i + 1:] if len(cells) == 4)
    raise ValueError("櫃買中心未提供可解析的日報")


def bank_rates(page):
    report = Tables(fetch(BANK + page))
    text = normalize(" ".join(" ".join(item.split()) for item in report.text))
    stamp = re.search(r"更新(?:時間|日期)\s*[:：]\s*(\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日)\s*(AM|PM|上午|下午)?\s*(\d{1,2})\s*(?:時|:)\s*(\d{1,2})", text, re.I)
    if not stamp:
        raise ValueError("台新牌告缺少更新時間")
    day = report_date(re.sub(r"\s+", "", stamp[1]))
    period = (stamp[2] or "").upper()
    hour = int(stamp[3])
    if period:
        hour = hour % 12 + (12 if period in ("PM", "下午") else 0)
    updated = datetime(day.year, day.month, day.day, hour, int(stamp[4]), tzinfo=TAIPEI)
    values = {}
    for row in report.rows:
        if len(row) < 2:
            continue
        code = re.search(r"\b([A-Z]{3})\b", row[0], re.ASCII)
        if code and code[1] in CODES and re.fullmatch(r"\d+\.\d+", row[1]):
            values[code[1]] = row[1]
    if set(values) != set(CODES):
        raise ValueError("台新牌告幣別不完整")
    return {"quotedAt": updated.isoformat(), "values": values}


def update_fx():
    saved = previous("fx")
    pages = {
        "buy": "AW02020003.jsp", "sell": "AW02020004.jsp",
        "spotBuy": "AW02020001.jsp", "spotSell": "AW02020002.jsp",
    }
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = {side: pool.submit(bank_rates, page) for side, page in pages.items()}
        collect_independent("fx", saved, futures)


def update_overview(today, initial, closed):
    saved = previous("market")
    prior = today - timedelta(days=1)
    while prior.weekday() >= 5 or prior.isoformat() in closed:
        prior -= timedelta(days=1)

    def get_market(name, fetch_report):
        try:
            day, values = fetch_report(today)
        except (OSError, ValueError, KeyError, TypeError, LookupError):
            if name in saved or not initial:
                raise
            day, values = fetch_report(prior)
        if day > today:
            raise ValueError("日報日期晚於查詢日")
        return {"date": day.isoformat(), "values": values}

    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = {name: pool.submit(get_market, name, fn) for name, fn in
                   (("listed", listed_totals), ("otc", otc_totals))}
        collect_independent("market", saved, futures)


def collect_independent(name, saved, futures):
    updated = saved.copy()
    errors = []
    for key, future in futures.items():
        try:
            value = future.result()
            stamp = "date" if "date" in value else "quotedAt"
            if value[stamp] >= saved.get(key, {}).get(stamp, ""):
                updated[key] = value
        except (OSError, ValueError, TypeError, KeyError, LookupError, StopIteration) as error:
            errors.append(f"{key}: {error}")
    if updated != saved:
        write_snapshot(name, updated)
    if errors:
        raise ValueError("；".join(errors))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("dataset", choices=("institutional", "institutional-otc", "margin", "fx"))
    parser.add_argument("--initial", action="store_true", help="即使休市，也回補已公布歷史")
    args = parser.parse_args()
    today = datetime.now(TAIPEI).date()
    if args.dataset == "fx":
        update_fx()
        return

    schedule = calendar(today)
    closed = schedule.get("closed", {})
    if (today.weekday() >= 5 or today.isoformat() in closed) and not args.initial:
        print("證交所休市，略過當日查詢")
        return
    start = today - timedelta(days=205)
    # Both markets need a full calendar year for the YTD view.
    if args.dataset in ("institutional", "institutional-otc"):
        start = min(start, date(today.year, 1, 1))
    if args.dataset == "institutional":
        steps = (
            lambda: save_series("institutional", institutional_rows(history("TaiwanStockTotalInstitutionalInvestors", start, today)), start, today),
            lambda: update_overview(today, args.initial, closed),
        )
    elif args.dataset == "institutional-otc":
        rows = institutional_rows(history("TaiwanStockTotalInstitutionalInvestorsTPEx", start, today))
        save_series("institutional-otc", rows, start, today)
        return
    else:
        steps = (
            lambda: save_series("margin", margin_rows(history("TaiwanStockTotalMarginPurchaseShortSale", start, today)), start, today),
            lambda: save_series("index", index_rows(history("TaiwanStockPrice", start, today, "TAIEX")), start, today),
        )
    issues = []
    for step in steps:
        try:
            step()
        except (OSError, ValueError, KeyError, TypeError, LookupError) as error:
            issues.append(str(error))
    if issues:
        raise ValueError("；".join(issues))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, LookupError) as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
