export const pumpConnectionOptions=['法兰','卡套','管螺纹','腰型法兰','其他'];
export const pumpConnectionIndexes=[0,1,2,3,4,5,6];
export const pumpConnectionKeys=pumpConnectionIndexes.flatMap(i=>['Connection','ConnectionNote','CasingPressure'].map(s=>'pump'+i+s));
