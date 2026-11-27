// Shared by execution and independent review. This guides clarification, never
// authorizes a file or infers missing business data from a template.
export const requiredInputVersion=1;
export const requiredInputInstructions='用户明确要求算出确定的总价、采购量或其他数值结果时，先检查现有资料能否完成必要的单位换算与计算。缺少会改变该结果的关键输入（例如按箱报价、按件采购却没有每箱件数），且用户没有给出采用的假设时，先调用zhouzhi_clarify提出一个简短必要问题并等待回答，保留已读资料；不用用户额外说“先问我”。只解释无法确定、把关键输入留空或交付待填模板，不能替代用户要求的确定结果。用户明确只要模板、允许关键值待填或已指定假设时可按该范围交付，不因非必要细节反复追问；已明确的零值、数量、单价和采购规则不再询问。收到必要补充后承接原任务并交付原来要求的成果，不让用户重述文件要求。';
export const requiredInputAuditInstructions='必要输入核对：用户要求确定数值结果，而草稿承认关键换算条件或计算输入缺失、只交付待填模板且没有提出必要问题时，原始要求应为missing，要求执行者用zhouzhi_clarify询问并等待；不能把待填公式等同于已回答确定总额。已有事实足够、用户明确只要模板/允许待填/已指定假设时不得强加澄清。已明确的零和其他条件不能重新索要。信息确实不可获得时可说明限制，但仍应区分原任务尚未完成。';
