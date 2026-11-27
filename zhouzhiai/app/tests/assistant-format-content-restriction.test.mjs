import test from 'node:test';import assert from 'node:assert/strict';
import {taskContract} from '../server/assistant-task-contract.mjs';
test('explicit Excel/PPT delivery retains PPT when only original source columns, cover or title are refused',()=>{
 for(const clause of ['PPT不需要重复原始数量与单位列','PPT无需重复原始数量和单位','不需要在PPT里重复原始数量与单位列','PPT不用封面','PPT不要显示单价列']){const c=taskContract('只交付一份Excel和一份可编辑PPT。'+clause+'。');assert.equal(c.mode,'create',clause);assert.deepEqual([...c.formats].sort(),['pptx','xlsx'],clause);}
 assert.deepEqual(taskContract('制作Excel和PPT但PPT不需要重复原始数量与单位列').formats,['pptx','xlsx']);
});
test('content restrictions alone do not authorize new files, or swallow real delivery refusals later in the clause',()=>{
 for(const message of ['PPT不需要重复原始数量与单位列','PPT不用封面','解释“生成Excel和PPT，PPT不需要重复原始数量与单位列”'])assert.equal(taskContract(message).deliveryAuthorized,false,message);
 for(const clause of ['不要PPT','不需要PPT文件','不要生成PPT','PPT不需要重复原始数量与单位列也不要生成PPT','不需要在PPT里重复原始数量与单位列也不要输出PPT']){const c=taskContract('交付Excel和PPT。'+clause+'。');assert.deepEqual(c.formats,['xlsx'],clause);}
});
