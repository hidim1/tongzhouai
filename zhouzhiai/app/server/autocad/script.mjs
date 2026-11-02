import path from'node:path';
import {lispString as q}from'./protocol.mjs';
const helpers=[
`(defun zz-q (s / r c) (setq r "\\\"") (foreach c (vl-string->list (if s s "")) (setq r (strcat r (cond ((= c 34) "\\\\\\\"") ((= c 92) "\\\\\\\\") ((= c 10) "\\\\n") ((= c 13) "\\\\r") ((= c 9) "\\\\t") ((< c 32) " ") (T (chr c)))))) (strcat r "\\\""))`,
`(defun zz-text (d / s p) (setq s "") (foreach p d (if (or (= (car p) 3) (= (car p) 1)) (setq s (strcat s (cdr p))))) s)`,
`(defun zz-out (s) (write-line s zz-f))`,
`(defun zz-field (k v) (strcat "\\\"" k "\\\":" (zz-q v)))`,
`(defun zz-entity (e / d typ txt name) (setq d (entget e) typ (cdr (assoc 0 d))) (setq txt (if (member typ '("TEXT" "MTEXT" "ATTRIB" "ATTDEF")) (zz-text d) "")) (zz-out (strcat "{\\\"kind\\\":\\\"entity\\\"," (zz-field "handle" (cdr (assoc 5 d))) "," (zz-field "type" typ) "," (zz-field "layer" (cdr (assoc 8 d))) "," (zz-field "text" txt) "," (zz-field "block" (if (= typ "INSERT") (cdr (assoc 2 d)) "")) "," (zz-field "layout" (cdr (assoc 410 d))) "}")))`,
`(defun zz-fail (code) (if zz-f (progn (write-line (strcat "{\\\"error\\\":" (zz-q code) "}") zz-f) (close zz-f) (setq zz-f nil))) (command-s "_.QUIT" "_N"))`,
];
export function drawingScript({directory,edits=[]}){
 if([...directory].some(c=>c.codePointAt(0)>127))throw Error('CAD worker requires an ASCII-only alias to the external data directory');
 const f=name=>q(path.join(directory,name));const lines=['(setvar "FILEDIA" 0)','(setvar "CMDECHO" 0)','(if (getvar "LISPSYS") (setvar "LISPSYS" 1))',...helpers,`(setq zz-f (open ${f('inspection.ndjson')} "w" "utf8"))`,`(defun *error* (s) (zz-fail "CAD_SCRIPT_FAILED"))`];
 if(edits.length){
  const args=edits.map(e=>`(list ${q(e.handle)} ${q(e.expected)} ${q(e.replacement)})`).join(' ');
  lines.push(`(setq zz-edits (list ${args}) zz-valid T)`);
  lines.push(`(foreach p zz-edits (setq e (handent (car p)) d (if e (entget e) nil)) (if (not (and d (member (cdr (assoc 0 d)) '("TEXT" "MTEXT" "ATTRIB")) (= (zz-text d) (cadr p)))) (setq zz-valid nil)))`);
  lines.push(`(if (not zz-valid) (zz-fail "CAD_EDIT_CONFLICT"))`);
  lines.push(`(foreach p zz-edits (setq e (handent (car p)) d (entget e)) (setq d (vl-remove-if '(lambda (x) (= (car x) 3)) d)) (entmod (subst (cons 1 (caddr p)) (assoc 1 d) d)) (entupd e))`);
 }
 lines.push(`(setq zz-ss (ssget "_X") zz-count (if zz-ss (sslength zz-ss) 0))`);
 lines.push(`(zz-out (strcat "{\\\"kind\\\":\\\"drawing\\\",\\\"entityCount\\\":" (itoa zz-count) ",\\\"units\\\":" (itoa (getvar "INSUNITS")) ",\\\"nativeVersion\\\":" (zz-q (getvar "ACADVER")) "}"))`);
 lines.push(`(setq zz-row (tblnext "LAYER" T))`,`(while zz-row (zz-out (strcat "{\\\"kind\\\":\\\"layer\\\"," (zz-field "name" (cdr (assoc 2 zz-row))) ",\\\"color\\\":" (itoa (cdr (assoc 62 zz-row))) ",\\\"flags\\\":" (itoa (cdr (assoc 70 zz-row))) "}")) (setq zz-row (tblnext "LAYER")))`);
 lines.push(`(setq zz-row (tblnext "BLOCK" T))`,`(while zz-row (zz-out (strcat "{\\\"kind\\\":\\\"block\\\"," (zz-field "name" (cdr (assoc 2 zz-row))) ",\\\"external\\\":" (if (/= 0 (logand 12 (cdr (assoc 70 zz-row)))) "true" "false") "}")) (setq zz-row (tblnext "BLOCK")))`);
 lines.push(`(setq zz-i 0)`,`(while (< zz-i (min zz-count 25000)) (setq zz-e (ssname zz-ss zz-i)) (zz-entity zz-e) (if (= "INSERT" (cdr (assoc 0 (entget zz-e)))) (progn (setq zz-a (entnext zz-e)) (while (and zz-a (= "ATTRIB" (cdr (assoc 0 (entget zz-a))))) (zz-entity zz-a) (setq zz-a (entnext zz-a))))) (setq zz-i (1+ zz-i)))`);
 lines.push(`(zz-out (strcat "{\\\"kind\\\":\\\"complete\\\",\\\"truncated\\\":" (if (> zz-count 25000) "true" "false") "}"))`,`(close zz-f)`,`(setq zz-f nil)`);
 lines.push(`(command "_.SAVEAS" "_2018" ${f('drawing.dwg')})`,`(command "_.DXFOUT" ${f('drawing.dxf')} "16")`,`(princ "\\nZHOUZHI-CAD-COMPLETE\\n")`,`(command "_.QUIT" "_N")`,'');
 return lines.join('\n');
}
