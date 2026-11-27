// Only the material label can supply the grade. Keep alternatives, qualified
// selections, and grades mentioned as accessories out of automatic inheritance.
export function declaredDuplexGrade(value){
 const label=String(value??'').trim();
 const match=label.match(/^(?:(?:双相(?:不锈)?钢|duplex(?: stainless steel)?|不锈钢|SS|SUS)\s*)?(2205|2507)$/i);
 return match?.[1]??null;
}

export function needsDuplexGrade(value){
 const label=String(value??'');
 return /双相(?:不锈)?钢|duplex|(?:^|[^\d])(?:2205|2507)(?!\d)/i.test(label)&&!declaredDuplexGrade(label);
}
