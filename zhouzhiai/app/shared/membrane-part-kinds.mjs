export function partKinds(name){
 if(name==='管路')return ['PP','FL','CP'];
 if(/^(?:管段 |管路（)/.test(name))return ['PP'];if(/^法兰[ （]/.test(name))return ['FL'];if(/^卡箍[ （]/.test(name))return ['CP'];if(/^客户接口 /.test(name))return ['IF'];
 if(/过滤器/.test(name))return ['FB'];
 if(/泵/.test(name))return ['PK'];if(/变频/.test(name))return ['FC'];if(/膜壳|膜元件/.test(name))return ['FM'];if(/调节阀/.test(name))return ['VC'];if(/手动.*(?:阀|切换)/.test(name)&&!/排气阀/.test(name))return ['VB'];if(/切换|自动阀/.test(name))return ['VP'];if(/止回阀/.test(name))return ['VR'];if(/取样阀/.test(name))return ['VS'];if(/排气阀/.test(name))return ['VE'];if(/检修|手动|排放|排空|排污/.test(name))return ['VB'];if(/液位/.test(name))return ['LT','LIT'];if(/压力变送|压力传感/.test(name))return ['PT','PIT'];if(/压力表/.test(name))return ['PI'];if(/温度传感|温度变送/.test(name))return ['TT','TIT'];if(/温度表|温度计/.test(name))return ['TI'];if(/流量/.test(name))return ['FI','FT','FIT'];if(/换热/.test(name))return ['HZ'];if(/罐|水箱/.test(name))return ['TK'];if(/过滤器/.test(name))return ['FB'];return [];
}
