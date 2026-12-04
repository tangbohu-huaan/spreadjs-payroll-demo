// Font Awesome 4.7 pictograms. All labels are also exposed as ordinary text.
export const navGroups = [
  ["工作台", [["overview", "工作概览", "f0e4"]]],
  [
    "算薪模板",
    [
      ["templates", "公共模板", "f00a"],
      ["enterprise", "企业模板", "f0b1"],
      ["rules", "规则与字段", "f1de"],
      ["releases", "权限与发布", "f132"],
    ],
  ],
  [
    "薪酬业务",
    [
      ["tasks", "算薪批次", "f073"],
      ["imports", "补录管理", "f093"],
      ["exceptions", "异常处理", "f071"],
      ["results", "结果台账", "f02d"],
    ],
  ],
  [
    "数据中心",
    [
      ["staff", "员工档案", "f0c0"],
      ["att", "月度考勤", "f017"],
      ["salary", "薪资数据", "f0ce"],
    ],
  ],
  [
    "体验资源",
    [
      ["samples", "样表下载", "f019"],
      ["journal", "操作记录", "f1da"],
    ],
  ],
];
export const navPages = Object.fromEntries(
  navGroups.flatMap(([group, entries]) =>
    entries.map(([id, title]) => [id, { group, title }]),
  ),
);
export const icon = (code) =>
  '<i class="nav-glyph" aria-hidden="true">' +
  String.fromCodePoint(parseInt(code, 16)) +
  "</i>";
