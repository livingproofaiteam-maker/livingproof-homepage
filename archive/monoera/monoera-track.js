/* モノエラ: count clicks on affiliate links WITHOUT changing where they go.
   The link's href stays exactly the ASP-provided code or official URL. On click we only send a small
   beacon (article, product, ASP; no personal data, no cookie) to /api/click on our own site, and the
   browser follows the original link as usual. If the beacon fails, the link still works.
   For ASP banner/link codes we cannot edit, wrap them: <div data-track-wrap data-product=".." data-asp="..">CODE</div> */
(function(){
  var article = location.pathname.replace(/[^a-z0-9\-\/.]/gi,'').slice(0,120);
  function send(a){
    var box = a.closest('[data-track-wrap]') || a;
    var body = JSON.stringify({ a: article, p: String(box.dataset.product || a.dataset.product || '').slice(0,60), s: String(box.dataset.asp || a.dataset.asp || '').slice(0,20) });
    try { if (navigator.sendBeacon) { navigator.sendBeacon('/api/click', new Blob([body], { type: 'application/json' })); return; } } catch (e) {}
    try { fetch('/api/click', { method: 'POST', body: body, keepalive: true, headers: { 'content-type': 'application/json' } }).catch(function(){}); } catch (e) {}
  }
  document.addEventListener('click', function(e){
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    if (a.dataset.track === '1' || a.closest('[data-track-wrap]')) send(a);
  }, true);
})();
