// Screen directions: negative yaw turns the boat's nose left, positive turns right.
export const facingAngles=Object.freeze({front:0,left:-Math.PI/2,right:Math.PI/2,back:Math.PI});
export function createIdleMotion(random=Math.random){
 let nextTurn=null,turnAt=null,wasPaused=false;
 const schedule=now=>now+7000+random()*3000;
 return (now,{paused=false,reduced=false}={})=>{
  if(paused||reduced){wasPaused=true;turnAt=null;nextTurn=null;return{yaw:0,pitch:0,roll:0,bob:0,turning:false};}
  if(nextTurn===null||wasPaused){nextTurn=schedule(now);wasPaused=false;}
  if(turnAt===null&&now>=nextTurn)turnAt=now;
  const t=now/1000;
  let spin=0;
  if(turnAt!==null){
   const p=Math.min(1,(now-turnAt)/5200),ease=p*p*p*(p*(p*6-15)+10);
   spin=ease*Math.PI*2;
   if(p===1){turnAt=null;nextTurn=now+28000+random()*16000;}
  }
  return{yaw:spin+Math.sin(t*.63)*.22+Math.sin(t*.21)*.07,
   pitch:Math.sin(t*.81)*.055+Math.sin(t*.42)*.035,roll:Math.sin(t*1.05)*.035,
   bob:Math.sin(t*1.5)*.045,turning:turnAt!==null};
 };
}
