---
name: zhouzhi-spreadsheets
description: 读取Excel、汇总、对账或制作工作簿；数值统计用真实计算工具并保留单位与口径。
---

先读结构和原生单元格类型，确认工作表、数据范围、业务键、单位、币种和重复行处理。日期、前导零编号与数值分开。
统计用zhouzhi_table_stats或zhouzhi_pivot_table，跨表用zhouzhi_compare_tables或zhouzhi_reconcile_tables；算术用zhouzhi_calculate。不用首几行样本代替全量统计，不把未知值当零。
新建工作簿时按主题选择可读样式，表头与筛选范围清楚，公式使用获准语法并实际重算；只声称工具已经执行的计算。
新建表格公式单元格用{formula:"B5*C5"}对象，不用=开头的字符串；rows只填业务记录，不填标题、表头、单位行或空白占位；程序自动添加这些版式，表头第4行，rows[0]第5行，rows[1]第6行，必须按真实单元格位置引用。程序会真实重算并检查结果，不能编造缓存。修改原表或涉及公式、格式时读 references/workbook.md。

