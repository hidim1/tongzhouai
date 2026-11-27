const str={type:'string'},number={type:'number'},fontSize={type:'number',minimum:20,maximum:100},strings={type:'array',items:str};
const obj=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const rect={x:number,y:number,width:number,height:number};
export const canvasPresentationSchema=obj({
 design:obj({rationale:str,background:str,textColor:str,accentColor:str,fontFamily:str}),
 assets:{type:'array',items:obj({id:str,kind:{type:'string',enum:['uploaded','brand','generated']},fileId:str,prompt:str,alt:str})},
 slides:{type:'array',maxItems:30,items:obj({layout:{type:'string',enum:['canvas']},title:str,background:str,notes:str,elements:{type:'array',maxItems:32,items:{anyOf:[
  obj({kind:{type:'string',enum:['text']},id:str,...rect,text:str,fontSize,bold:{type:'boolean'},color:str,role:{type:'string',enum:['title','body','caption']}}),
  obj({kind:{type:'string',enum:['image']},id:str,...rect,assetId:str,fit:{type:'string',enum:['contain','cover']},layer:{type:'string',enum:['background','content']}}),
  obj({kind:{type:'string',enum:['shape']},id:str,...rect,geometry:{type:'string',enum:['rect','roundRect','ellipse','rightArrow']},fill:str,lineColor:str,lineWidth:number,layer:{type:'string',enum:['background','content']}}),
  obj({kind:{type:'string',enum:['table']},id:str,...rect,headers:strings,rows:{type:'array',items:strings},columnWeights:{type:'array',items:number},fontSize}),
  obj({kind:{type:'string',enum:['chart']},id:str,...rect,chartType:{type:'string',enum:['bar','line']},categories:strings,series:{type:'array',items:obj({name:str,values:{type:'array',items:number}})},unit:str}),
 ]}}})},
});
const layoutElement=(kind,style={})=>obj({kind:{type:'string',enum:[kind]},id:str,...rect,...style});
export const presentationLayoutElementSchema={anyOf:[layoutElement('text',{fontSize,bold:{type:'boolean'},color:str}),layoutElement('table',{fontSize,columnWeights:{type:'array',items:number}}),layoutElement('image'),layoutElement('chart'),layoutElement('shape',{fill:str,lineColor:str,lineWidth:number})]};
export const presentationReviewSchema=obj({acceptable:{type:'boolean'},problems:strings,repairs:{type:'array',maxItems:30,items:obj({index:{type:'integer'},elements:{type:'array',maxItems:32,items:presentationLayoutElementSchema}})}});
export const workbookSchema=obj({sheets:{type:'array',maxItems:8,items:obj({name:str,columns:{type:'array',maxItems:20,items:obj({label:str,kind:{type:'string',enum:['text','number','currency','percentage','date']}})},rows:{type:'array',maxItems:5000,items:{type:'array',items:{anyOf:[{type:['string','number','boolean','null']},obj({formula:str})]}}}})}});
export const documentDeliveryInstructions=`按成果的实际用途组织内容，不照搬聊天口吻、段落或Markdown符号。Word和PDF的body使用完整Markdown结构：标题层级、自然段落、真实列表、必要表格；生成器会转成原生标题、加粗、列表、表格和分页，不能用空格画表或把正文放在代码围栏内。通知、简报不强加封面、编制说明或大段免责声明；报告保留关键依据和结论。同时交付表格和演示文稿时，同一编号的单件数值、行合计及小计口径要对照，不能用单件换算值代替行合计。用户要求每份都注明的内容要进入每份成果可见文字。Excel的workbook按实际工作需要规划最少的工作表，正文列不得塞入长报告；columns[].kind明确text/number/currency/percentage/date，数值用JSON数字、日期用真实完整YYYY-MM-DD，账号/编号用text，缺值用null或待确认，不能猜测日期、把未知值当零、把数值全写成字符串。公式单元格使用对象{formula:"B5*C5"}，不能把=开头的公式当数值字符串。rows只含业务数据，从第一条业务记录开始；不要在rows重复标题、单位行、表头或为行号添加空白占位。程序自动添加标题和表头，通用表的表头在第4行，rows[0]写入第5行，rows[1]写入第6行，引用必须用真实位置；如小计D5=B5*C5、D6=B6*C6，总额用SUM(D5:D7)。公式只放number/currency/percentage列，由程序白名单检查、真实重算并核对缓存结果，不执行外链、宏或网络公式。workbook.rows列数必须与表头一致，保留全量记录、单位和来源；body只放必要简短说明，不重复整张表。不需要workbook时为null。Markdown文件保留有效结构和空行，不重复文件标题、套系统页脚或原样输出转义的排版字符。所有成果以事实为先，不编造数据、Logo、图片或引用。`;
