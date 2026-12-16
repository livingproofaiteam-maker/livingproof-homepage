/* Copy buttons for the e-mail address: copy on click, fall back to selecting the text. */
document.querySelectorAll('button.copy').forEach(function(b){
  b.addEventListener('click',function(){
    var el=document.getElementById(b.dataset.copy); if(!el) return;
    var t=el.textContent.trim();
    function sel(){var r=document.createRange(); r.selectNodeContents(el); var s=getSelection(); s.removeAllRanges(); s.addRange(r); b.textContent='選択しました';}
    try{ navigator.clipboard.writeText(t).then(function(){b.textContent='コピーしました';},sel); }catch(e){ sel(); }
  });
});
