import fs from 'node:fs';import path from 'node:path';
import {DATA,SERVER} from '../config.mjs';import {isMember} from '../member-policy.mjs';import {createComputerBroker} from './broker.mjs';
const enabled=()=>!isMember()&&(SERVER||process.env.ZHOUZHI_COMPUTER_TEST==='1')&&process.env.ZHOUZHI_COMPUTER_CONTROL!=='0';
const keyFile=process.env.ZHOUZHI_COMPUTER_KEY_FILE||path.join(DATA,'private/computer-control-key.pem');
let key=null;if(enabled()&&fs.existsSync(keyFile)){if(fs.lstatSync(keyFile).isSymbolicLink())throw Error('电脑操控密钥路径无效');key=fs.readFileSync(keyFile,'utf8');}
export const computerBroker=createComputerBroker({allowed:()=>enabled()&&!!key,privateKey:key});
