"""Run against a started demo. Every run gets a new, isolated visitor session."""
import concurrent.futures
import http.cookiejar
import json
import os
import urllib.error
import urllib.request

BASE = os.getenv("DEMO_URL", "http://127.0.0.1:18139")
SEED = "attendance-v1"


class Visitor:
    def __init__(self):
        self.client = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        )

    def call(self, action, expected=200, **data):
        request = urllib.request.Request(
            BASE + "/api/" + action,
            json.dumps(data).encode(),
            {"Content-Type": "application/json"},
        )
        try:
            response = self.client.open(request, timeout=30)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            body = json.load(response)
            assert response.status == expected, (action, response.status, body)
            return body


def main():
    visitor = Visitor()
    call = visitor.call
    k = call("newTask", template=SEED, month="2026-11", dept="全部", people="")
    task = k["id"]

    partial_call = Visitor().call
    partial = partial_call("newTask", template="partial-v1", month="2026-11", dept="全部", people="")
    check = partial_call("refresh", task=partial["id"], rev=1)
    assert (check["valid"], check["errors"], check["total"], check["netTotal"]) == (97,3,676400,None)
    assert partial_call("task", task=partial["id"])["task"]["versions"] == 0
    partial_call("calculate", task=partial["id"], rev=1)
    saved = partial_call("result", task=partial["id"], version=1)
    assert partial["count"] == 100
    missing = {"E003":168, "E037":152, "E082":160}
    assert {row["key"] for row in saved["rows"] if row["errors"]} == set(missing)
    assert saved["rows"][-1]["key"] == "E100"
    rows = [dict(row=i, key=key, month="2026-11", values={"hours":hours}, sourceCols={"hours":"C"})
            for i,(key,hours) in enumerate(missing.items(),2)]
    plan = partial_call("preview", task=partial["id"], rev=1, source="工时补录", target="att",
                        rows=rows, overwrite=False)
    assert all(row["status"]=="新增" for row in plan["diffs"])
    partial_call("commit", task=partial["id"], rev=1, token=plan["token"])
    partial_call("calculate", task=partial["id"], rev=2)
    revised = partial_call("result", task=partial["id"], version=2)
    assert (revised["valid"], revised["errors"], revised["total"]) == (100,0,694880)
    assert partial_call("result", task=partial["id"], version=1)==saved
    selected = partial_call("newTask", template="hourly-v1", month="2026-12", dept="全部", people="E100")
    value = partial_call("refresh", task=selected["id"], rev=1)
    assert value["valid"] == 1 and value["netTotal"] == 177 * 46


    original = Visitor().call
    template = original("structure", template="attendance-original-v1")
    assert [len(s["cols"]) for s in template["sheets"]] == [45, 84, 20, 9, 3]
    assert len(template["sheets"][-1]["parameterRows"]) == 13
    assert sum(c["mode"] == "formula" for c in template["sheets"][0]["cols"]) == 32
    assert template["sheets"][0]["cols"][37]["mode"] == "manual"
    original_task = original("newTask", template=template["id"], month="2026-11", dept="全部", people="E001")["id"]
    original("calculate", task=original_task, rev=1)
    original_result = original("result", task=original_task, version=1)
    assert (original_result["valid"], original_result["total"], original_result["netTotal"]) == (1, 2989.05, None)
    original("edit", task=original_task, rev=1, changes=[{"key":"E001","col":"salary_I","value":80}])
    assert original("refresh", task=original_task, rev=2)["total"] == 3302.84

    store = Visitor().call
    store_task = store("newTask", template="store-v1", month="2026-11", dept="全部", people="")["id"]
    store("calculate", task=store_task, rev=1)
    payroll = store("result", task=store_task, version=1)
    assert (payroll["valid"], payroll["errors"], payroll["total"], payroll["netTotal"]) == (100, 0, 905297.97, 887667.97)
    for line in payroll["rows"]:
        trace = {entry["id"]:entry["value"] for entry in line["trace"]}
        assert round(trace["gross"]-trace["deductions"], 2) == trace["net"]
        assert trace["lossCharge"] == (500 if trace["jobCode"] == 3 and trace["loss"] > 0.05 else 0)
        assert trace["lossBonus"] == (600 if trace["jobCode"] == 3 and trace["loss"] <= 0.03 else 0)
    store("edit", task=store_task, rev=1, changes=[{"key":"E004","col":"adjust","value":100}])
    revised_store = store("refresh", task=store_task, rev=2)
    assert (revised_store["total"], revised_store["netTotal"]) == (905397.97, 887767.97)
    assert store("result", task=store_task, version=1) == payroll

    # Independent expectation from the virtual roster, with E003 missing hours.
    expected = sum(
        (25 + i % 8) * (18 + i % 5) * 8 + (0 if i % 5 == 0 else 60 + i % 4 * 10)
        for i in range(1, 100) if i != 3
    )
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        runs = list(pool.map(lambda _: call("calculate", task=task, rev=1), range(2)))
    assert all(k["versions"] == 1 for k in runs)
    first = call("result", task=task, version=1)
    assert (first["valid"], first["errors"], first["total"]) == (98, 1, expected)
    assert first["rows"][2]["errors"][0]["cell"] == "月考勤统计表!E4"
    assert first["rows"][4]["amounts"]["heat"] == 0
    assert first["rows"][0]["name"] == first["rows"][1]["name"]
    assert first["rows"][0]["amounts"]["base"] == 3952
    assert first["rows"][1]["amounts"]["base"] == 4320

    def row(line, key, value, month="2026-11", col="att_5"):
        return dict(row=line, key=key, month=month, values={col: value}, sourceCols={col: "C"})

    rows = [row(2, "E003", 140), row(3, "E001", 0), row(4, "E002", "错"),
            row(5, "E004", 80), row(6, "E004", 95), row(7, "E005", 99, "2026-10"),
            row(8, "E999", 115)]
    args = dict(task=task, rev=1, source="工时补录", target="att", rows=rows, overwrite=False)
    preview = call("preview", **args)
    assert [r["status"] for r in preview["diffs"]] == ["新增", "跳过"] + ["异常"] * 5
    assert call("task", task=task)["task"]["rev"] == 1
    call("commit", task=task, rev=1, token=preview["token"])
    call("commit", expected=422, task=task, rev=1, token=preview["token"])
    call("calculate", task=task, rev=2)
    second = call("result", task=task, version=2)
    assert (second["valid"], second["errors"], second["total"]) == (99, 0, expected + 4010)
    assert any(t["origin"] == "工时补录!C2" for t in second["rows"][2]["trace"])
    assert call("result", task=task, version=1) == first

    notes = call("preview", task=task, rev=2, source="主表备注", target="main",
                 rows=[row(2, "E003", "已核对", col="main_40")], overwrite=False)
    assert notes["count"] == 1
    call("commit", task=task, rev=2, token=notes["token"])
    call("edit", expected=403, task=task, rev=3,
         changes=[dict(key="E001", col="main_24", value=123)])
    call("scope", task=task, rev=3, month="2026-10", dept="全部", people="E001,E003")
    call("calculate", task=task, rev=4)
    earlier = call("result", task=task, version=3)
    assert earlier["month"] == "2026-10" and earlier["rows"][0]["amounts"]["base"] == 25 * 151
    assert call("result", task=task, version=1)["month"] == "2026-11"

    failed = call("newTask", template=SEED, month="2026-11", dept="全部", people="E003", simulate=True)
    retry_id = failed["id"]
    call("calculate", expected=422, task=retry_id, rev=1)
    call("edit", task=retry_id, rev=1, changes=[dict(key="E003", col="att_5", value=150)])
    retried = call("retry", task=retry_id, rev=2, sheet="att")
    assert retried["times"]["salary"] == failed["times"]["salary"]
    call("calculate", task=retry_id, rev=3)
    assert call("result", task=retry_id, version=1)["total"] == 4290

    # Stable references survive a column insertion. Removing a bound column blocks publication.
    call("role", role="editor")
    call("result", expected=403, task=task, version=1)
    draft = call("draft", template=SEED)
    draft_id = draft["id"]
    call("publish", expected=403, template=draft_id, rev=draft["rev"], note="核对版")
    call("role", role="admin")
    cols = draft["sheets"][0]["cols"]
    cols.insert(0, dict(id="new_note", name="附注", type="text", mode="manual", field="", expr=""))
    saved = call("save", template=draft_id, rev=draft["rev"], definition=draft)
    probe = call("test", template=draft_id, rev=saved["rev"], col="main_24")
    assert probe["value"] == 3952 and "M2" in probe["formula"] and "Q2" in probe["formula"]
    saved["bindings"]["subtotal"] = "deleted"
    saved = call("save", template=draft_id, rev=saved["rev"], definition=saved)
    call("publish", expected=422, template=draft_id, rev=saved["rev"], note="核对版")
    saved["bindings"]["subtotal"] = "main_33"
    saved = call("save", template=draft_id, rev=saved["rev"], definition=saved)
    published = call("publish", template=draft_id, rev=saved["rev"], note="插列核对")
    assert published["version"] == 2
    call("disable", template=SEED, rev=1)
    call("role", role="operator")
    call("newTask", expected=403, template=SEED, month="2026-11", dept="全部", people="")
    assert call("task", task=task)["definition"]["version"] == 1
    call("role", role="admin")
    grants = call("grants", template=draft_id)
    grants["operator"] = ["view"]
    call("authorize", template=draft_id, grants=grants)
    call("role", role="operator")
    assert not call("home")["tasks"]
    call("result", expected=403, task=task, version=1)
    Visitor().call("task", expected=403, task=task)
    print("PASS · 月度匹配、收入勾稽、来源重试、主辅表导入、版本固定、当前权限与访客隔离")


if __name__ == "__main__":
    main()

