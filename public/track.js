(function(){
function ev(name,params){try{if(window.gtag)gtag('event',name,params||{});}catch(e){}}
document.addEventListener('click',function(e){
  var a=e.target.closest&&e.target.closest('a');if(!a)return;
  var href=a.getAttribute('href')||'';
  if(href.indexOf('/app/')===0)ev('cta_login_click',{link_text:(a.textContent||'').trim().slice(0,30),page_path:location.pathname});
  else if(href.indexOf('/guide/')===0)ev('guide_click',{link_url:href,page_path:location.pathname});
});
document.querySelectorAll('.share-site,#shareSite').forEach(function(b){b.addEventListener('click',function(){
  var data={title:'繳費管家 DueKeeper',text:'我用繳費管家管每個月自動扣的錢，到期前會提醒。免費的，你也試試：',url:(location.pathname.indexOf('/guide/')===0?location.origin+location.pathname:location.origin+'/')+'?utm_source=share&utm_medium=referral'};
  ev('share_click',{page_path:location.pathname});
  if(navigator.share){navigator.share(data).catch(function(){});}
  else if(navigator.clipboard){navigator.clipboard.writeText(data.text+data.url).then(function(){b.textContent='連結已複製';});}
});});
})();
