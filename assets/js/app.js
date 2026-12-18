
(function(){
  'use strict';
  var CONFIG = window.REPERIO_CONFIG || {apiBase:'', mode:'local'};
  var GAS = /script\.google\.com/.test(CONFIG.apiBase || '');
  var state = {items:[], view:'all', cat:null, folder:null, bucket:null, q:'', results:null, web:null};

  var $ = function(s,r){return (r||document).querySelector(s)};
  var $$ = function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};

  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}

  function domain(u){try{return new URL(u).hostname.replace(/^www\./,'');}catch(e){return '';}}
  function normUrl(u){
    try{
      var x=new URL(u);
      var host=x.hostname.toLowerCase().replace(/^www\./,'');
      var path=x.pathname.replace(/\/+$/,'')||'/';
      var drop=/^(utm_|gclid$|fbclid$|mc_cid$|mc_eid$|igshid$|spm$|si$|ref_src$|_ga$|gclsrc$)/i;
      var q=(x.search||'').replace(/^\?/,'').split('&')
        .filter(function(p){return p&&!drop.test(p.split('=')[0]);}).sort();
      return host+path+(q.length?'?'+q.join('&'):'');
    }catch(e){return String(u||'').trim().toLowerCase();}
  }
  function findDup(url){
    var k=normUrl(url);
    for(var i=0;i<state.items.length;i++){
      if(normUrl(state.items[i].url)===k)return state.items[i];
    }
    return null;
  }
  var ACR={kyc:1,fd:1,sip:1,stp:1,swp:1,pan:1,mf:1,amc:1,rta:1,kra:1,nav:1,emi:1,upi:1,gst:1,nse:1,bse:1,arn:1,euin:1,crm:1,uti:1,amfi:1,sebi:1,cas:1};
  function normaliseTag(v){
    var s=String(v||'').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu,' ').replace(/\s+/g,' ').trim();
    s=s.replace(/\b(for|the|a|an|of|new|my|is|to|and)\b/g,' ').replace(/\s+/g,' ').trim();
    if(!s)return '';
    return s.split(' ').slice(0,3).map(function(w){
      return ACR[w]?w.toUpperCase():w.charAt(0).toUpperCase()+w.slice(1);
    }).join(' ');
  }
  function letter(t){var m=(t||'?').match(/[A-Za-z0-9]/);return (m?m[0]:'?').toUpperCase();}
  function hue(s){var h=0;for(var i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))>>>0;
    var pal=['#e8e3d9','#cfd3d8','#b9bec4','#dfe2e6','#c7ccd2','#d6d9dd'];return pal[h%pal.length];}
  function ago(iso){
    var d=new Date(iso), n=Date.now(), s=Math.max(1,(n-d.getTime())/1000);
    if(s<60)return 'just now';
    if(s<3600)return Math.round(s/60)+'m ago';
    if(s<86400)return Math.round(s/3600)+'h ago';
    if(s<2592000)return Math.round(s/86400)+'d ago';
    if(s<31536000)return Math.round(s/2592000)+'mo ago';
    return Math.round(s/31536000)+'y ago';
  }

  /* ---------------- store ---------------- */
  var LS='reperio.items.v1';
  function localItems(){
    try{var raw=localStorage.getItem(LS);if(raw)return JSON.parse(raw);}catch(e){}
    return null;
  }
  function persist(){
    if(CONFIG.mode==='sheet')return;
    try{localStorage.setItem(LS,JSON.stringify(state.items));}catch(e){}
  }
  function apiUrl(id){
    var b=CONFIG.apiBase||'';
    if(GAS)return b+'?action='+(id?'delete':'list');
    return b+'/api/bookmarks'+(id?'/'+encodeURIComponent(id):'');
  }
  function load(){
    if(CONFIG.mode==='sheet'){
      return fetch(apiUrl(),{credentials:GAS?'omit':'include'})
        .then(function(r){if(!r.ok)throw new Error('http '+r.status);return r.json();})
        .then(function(d){return (d.bookmarks||[]).map(normalise);});
    }
    var l=localItems();
    if(!l&&window.__SAMPLE)l=window.__SAMPLE;
    return Promise.resolve(l||[]);
  }
  function normalise(b){
    b.domain=b.domain||domain(b.url);
    b.tags=b.tags||[];b.category=b.category||'Unsorted';b.folder=b.folder||'';
    b.addedAt=b.addedAt||new Date().toISOString();
    b.visits=b.visits||0;
    return b;
  }

  /* ---------------- search ---------------- */
  var ALIAS={
    kyc:['know your customer','identity verification','re-kyc','verification'],
    fd:['fixed deposit','term deposit','fd rates'],
    emi:['equated monthly instalment','loan repayment'],
    sip:['systematic investment plan','mutual fund'],
    upi:['unified payments interface','payments'],
    gst:['goods and services tax','gst return'],
    pan:['permanent account number','tax id'],
    aadhaar:['uidai','identity'],
    ifsc:['bank branch code'],
    cibil:['credit score','credit report'],
    ipo:['initial public offering','listing'],
    demat:['demat account','trading account'],
    nav:['net asset value'],
    cagr:['compound annual growth rate'],
    rbi:['reserve bank of india','central bank'],
    sebi:['securities and exchange board'],
    tax:['income tax','filing','return']
  };
  function norm(s){return String(s||'').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu,' ').replace(/\s+/g,' ').trim();}
  var STOP={'a':1,'an':1,'the':1,'i':1,'me':1,'my':1,'we':1,'is':1,'are':1,'am':1,'was':1,
    'to':1,'of':1,'in':1,'on':1,'at':1,'for':1,'and':1,'or':1,'it':1,'this':1,'that':1,
    'who':1,'what':1,'how':1,'where':1,'when':1,'which':1,'with':1,'about':1,'from':1,
    'do':1,'does':1,'can':1,'you':1,'your':1,'show':1,'find':1,'get':1,'page':1,'link':1};
  function terms(q){
    var raw=norm(q).split(' ').filter(function(t){return t.length>1&&!STOP[t];});
    var out=[];
    raw.forEach(function(t){
      out.push({t:t,w:1,src:t,p:true});
      (ALIAS[t]||[]).forEach(function(a){
        a.split(' ').forEach(function(w){if(w.length>2&&!STOP[w])out.push({t:w,w:.55,src:t,p:false});});
      });
    });
    return out;
  }
  function hit(field,t,allowPrefix){
    if(!field)return false;
    if(field.set[t])return true;
    for(var i=0;i<field.arr.length;i++){
      var w=field.arr[i];
      if(allowPrefix&&w.length>t.length&&w.indexOf(t)===0)return true;   // zer -> zerodha
      if(t.length>=5&&w.indexOf(t)>-1)return true;                       // substant -> substring
    }
    return false;
  }
  function fieldOf(s){
    var arr=norm(s).split(' ').filter(Boolean), set={};
    arr.forEach(function(x){set[x]=1;});
    return {arr:arr,set:set};
  }
  function scoreItem(it,T){
    var title=fieldOf(it.title), desc=fieldOf(it.description), tags=fieldOf(it.tags.join(' ')),
        cat=fieldOf(it.category), dom=fieldOf(it.domain);
    var s=0, why=null, matched=0, asked=0;
    T.forEach(function(o){
      var t=o.t,w=o.w,p=o.p;
      if(!t)return;
      if(p)asked++;
      var before=s;
      if(hit(tags,t,p)){s+=6*w;why=why||('tagged '+t);}
      else if(hit(title,t,p)){s+=5*w;why=why||('title matches '+t);}
      else if(hit(cat,t,p)){s+=3*w;why=why||('in '+it.category);}
      else if(hit(desc,t,p)){s+=2*w;why=why||('mentions '+t);}
      else if(hit(dom,t,p)){s+=1*w;}
      if(s>before&&p)matched++;
    });
    if(asked>1&&matched===asked)s+=3;      // every word matched
    else if(asked>1&&matched===0)return {score:0,why:null};
    if(it.favorite)s+=.4;
    s+=Math.min(it.visits,10)*.05;
    return {score:s,why:why};
  }
  function search(q){
    if(!q.trim())return null;
    var T=terms(q);
    var out=state.items.map(function(it){
      var r=scoreItem(it,T);return {it:it,score:r.score,why:r.why};
    }).filter(function(r){return r.score>0;})
      .sort(function(a,b){return b.score-a.score;});
    if(!out.length)return out;
    var top=out[0].score;
    return out.filter(function(r){return r.score>=Math.max(1.2,top*0.28);}).slice(0,40);
  }

  /* ---------------- render ---------------- */
  function visible(){
    if(state.results)return state.results.map(function(r){return r.it;});
    var list=state.items.slice();
    if(state.view==='recent')list=list.sort(function(a,b){return new Date(b.addedAt)-new Date(a.addedAt);}).slice(0,24);
    else if(state.view==='fav')list=list.filter(function(b){return b.favorite;});
    else if(state.view==='untagged')list=list.filter(function(b){return !b.tags.length;});
    else if(state.view==='dups'){
      var seen={},keep={};
      list.forEach(function(b){var k=normUrl(b.url);if(seen[k]){keep[seen[k].id]=1;keep[b.id]=1;}else seen[k]=b;});
      list=list.filter(function(b){return keep[b.id];});
    }
    else list=list.sort(function(a,b){return new Date(b.addedAt)-new Date(a.addedAt);});
    if(state.cat)list=list.filter(function(b){return b.category===state.cat;});
    if(state.folder)list=list.filter(function(b){return (b.folder||'')===state.folder;});
    if(state.bucket)list=list.filter(function(b){var k=bucketOf(b);return k&&k.id===state.bucket;});
    return list;
  }

  function cardHTML(b){
    var tags=b.tags.slice(0,3).map(function(t){return '<span class="tag">'+esc(t)+'</span>';}).join('');
    return '<button class="card glass" data-id="'+esc(b.id)+'">'+
      '<div class="fav" style="background:'+hue(b.title)+'">'+esc(letter(b.title))+'</div>'+
      '<div class="ttl">'+esc(b.title)+'</div>'+
      '<div class="dom">'+esc(b.domain)+'</div>'+
      '<div class="foot"><div class="tags">'+(b.folder?'<span class="tag fold">'+esc(b.folder)+'</span>':'')+tags+'</div><div class="when">'+esc(ago(b.addedAt))+'</div></div>'+
      '</button>';
  }
  function rowHTML(r){
    var b=r.it;
    return '<button class="row glass" data-id="'+esc(b.id)+'">'+
      '<div class="fav" style="background:'+hue(b.title)+'">'+esc(letter(b.title))+'</div>'+
      '<div class="rmain"><div class="ttl">'+esc(b.title)+'</div>'+
      '<div class="dom">'+esc(b.domain)+' · '+esc(b.category)+'</div></div>'+
      '<div class="why">'+esc(r.why||'related')+'</div></button>';
  }

  function render(){
    renderHero();
    var list=visible(), host=$('#list');
    document.body.classList.toggle('is-empty', !state.items.length);
    document.body.classList.toggle('is-home', !state.q && state.view==='all' && !state.cat && !state.folder && !state.bucket);
    $('#count').textContent=list.length+(list.length===1?' bookmark':' bookmarks');
    if(!list.length){
      host.className='';
      host.innerHTML='<div class="emptywrap">'+
        (state.results?'':'<div class="bookanim" aria-hidden="true"><span class="ring"></span><span class="ring"></span><span class="ring"></span><span class="ribbon"></span></div>')+
        '<h3>'+(state.results?'No matches':'Nothing saved yet')+'</h3>'+
        '<p>'+(state.results?'Try a different word, or a tag like kyc or fd.':'Paste a link, or import the bookmarks you already have.')+'</p>'+
        (state.results?'':'<button class="btn primary" data-act="add">Add your first bookmark</button>')+
        '</div>';
      return;
    }
    if(state.results){
      host.className='rows';
      host.innerHTML=intentBar()+list.map(function(it){
        var r=state.results.filter(function(x){return x.it.id===it.id;})[0];
        return rowHTML(r);
      }).join('')+webBlock()+addRow();
      if(state.q && list.length<3)queueWeb(state.q);
    }else{
      host.className='grid';
      host.innerHTML=list.map(cardHTML).join('');
    }
  }

  function renderChips(){
    var cats={};
    state.items.forEach(function(b){cats[b.category]=(cats[b.category]||0)+1;});
    var order=Object.keys(cats).sort(function(a,b){return cats[b]-cats[a];});
    $('#chips').innerHTML='<button class="chip'+(!state.cat?' on':'')+'" data-cat="">All</button>'+
      order.map(function(c){
        return '<button class="chip'+(state.cat===c?' on':'')+'" data-cat="'+esc(c)+'">'+esc(c)+'</button>';
      }).join('');
  }
  function intentBar(){
    var topic=topicIn(state.q||'');
    if(!topic)return '';
    var acts={},order=[];
    state.items.forEach(function(b){
      if(!new RegExp('\\b'+topic+'\\b','i').test(textOf(b))&&topicIn(textOf(b))!==topic)return;
      actionsOf(b).forEach(function(a){ if(!acts[a]){acts[a]=0;order.push(a);} acts[a]++; });
    });
    if(!order.length)return '';
    var cur=actionIn(state.q||'');
    return '<div class="intents">'+
      order.map(function(a){
        var lbl=(ACTIONS.filter(function(x){return x.id===a;})[0]||{}).label||a;
        return '<button class="ichip'+(cur===a?' on':'')+'" data-intent="'+a+'">'+esc(lbl)+
               '<span class="n">'+acts[a]+'</span></button>';
      }).join('')+'</div>';
  }
  function webBlock(){
    if(!state.web)return '';
    if(state.web.error==='not_configured')return '';
    if(!state.web.results||!state.web.results.length)return '';
    return '<div class="webhead">From the web</div>'+
      state.web.results.map(function(r){
        return '<a class="webrow" href="'+esc(r.url)+'" target="_blank" rel="noopener noreferrer">'+
          '<div class="wm"><div class="t">'+esc(r.title)+'</div>'+
          '<div class="d">'+esc(domainOfSafe(r.url))+' &middot; '+esc(r.snippet||'')+'</div></div>'+
          '<span class="save" data-act="saveWeb" data-url="'+esc(r.url)+'" data-title="'+esc(r.title)+'">Save</span></a>';
      }).join('');
  }
  function queueWeb(q){
    if(state.webFor===q)return; state.webFor=q;
    state.web=null;
    var base=CONFIG.apiBase||'';
    fetch(base+'/api/websearch?q='+encodeURIComponent(q))
      .then(function(r){return r.json();})
      .then(function(d){ if(state.q!==q)return; state.web=d||{ok:false}; render(); })
      .catch(function(){});
  }
  function addRow(){
    return '<button class="addrow" data-act="add">'+
      '<span class="plus"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></span>'+
      '<span class="addtxt"><b>Add new link</b><i>Paste a URL and Reperio works out what it is</i></span>'+
      '</button>';
  }
  function renderHero(){
    var host=$('#heroShort'); if(!host)return;
    var counts={},order=[];
    state.items.forEach(function(b){
      var f=(b.folder||'').trim(); if(!f)return;
      if(!counts[f]){counts[f]=0;order.push(f);} counts[f]++;
    });
    order.sort(function(a,b){return counts[b]-counts[a];});
    var top=order.slice(0,6);
    var F='<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
    host.innerHTML=top.map(function(f){
      return '<button class="hshort" data-folder="'+esc(f)+'"><span class="c">'+F+'</span><span>'+esc(f)+'</span></button>';
    }).join('')+(order.length>6?'<button class="hshort" data-act="showAllFolders"><span class="c"><svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg></span><span>Show more</span></button>':'');
  }
  function renderSide(){
    var total=state.items.length;
    var fav=state.items.filter(function(b){return b.favorite;}).length;
    var untag=state.items.filter(function(b){return !b.tags.length;}).length;
    var dups=countDups();
    $('#side').innerHTML=
      '<div class="nav">'+
      navItem('all','All bookmarks',total)+
      navItem('recent','Recent',Math.min(total,24))+
      navItem('fav','Favourites',fav)+
      navItem('untagged','Untagged',untag)+
      navItem('dups','Duplicates',dups)+
      '</div>'+folderNav()+'<div class="seclabel">Buckets</div><div class="nav">'+
      BUCKETS.map(function(bk){
        var n=state.items.filter(function(x){var k=bucketOf(x);return k&&k.id===bk.id;}).length;
        if(!n)return '';
        return '<a class="navitem'+(state.bucket===bk.id?' on':'')+'" href="#" data-bucket="'+bk.id+'">'+
          '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h7"/></svg>'+
          '<span>'+esc(bk.name)+'</span><span class="n">'+n+'</span></a>';
      }).join('')+'</div>';
  }
  function folderNav(){
    var counts={},order=[];
    state.items.forEach(function(b){
      var f=(b.folder||'').trim();
      if(!f)return;
      if(!counts[f]){counts[f]=0;order.push(f);}
      counts[f]++;
    });
    if(!order.length)return '';
    order.sort(function(a,b){return counts[b]-counts[a];});
    return '<div class="seclabel">Folders</div><div class="nav">'+
      order.map(function(f){
        return '<a class="navitem'+(state.folder===f?' on':'')+'" href="#" data-folder="'+esc(f)+'">'+
          '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>'+
          '<span class="fname">'+esc(f)+'</span><span class="n">'+counts[f]+'</span></a>';
      }).join('')+'</div>';
  }
  function countDups(){
    var seen={},n=0;
    state.items.forEach(function(b){
      var k=normUrl(b.url);
      if(seen[k]){n+=2;}else{seen[k]=1;}
    });
    return n;
  }
  function navItem(id,label,n){
    return '<a class="navitem'+(state.view===id&&!state.cat?' on':'')+'" href="#" data-view="'+id+'">'+
      '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10"/></svg>'+esc(label)+
      '<span class="n">'+n+'</span></a>';
  }

  /* ---------------- add ---------------- */
  function suggest(url){
    var d=domain(url).toLowerCase(), all=state.items;
    var guess='Unsorted', tags=[];
    var rules=[[/(rbi|nse|sebi|incometax|uidai|gov)/,'Government'],
               [/(bank|groww|zerodha|cibil|cleartax|bankbazaar|angel|sbi|hdfc|icici|axis|kotak|paytm|phonepe)/,'Finance'],
               [/(mozilla|docs|developer|varsity)/,'Learning'],
               [/(calculator|tool)/,'Tools']];
    rules.forEach(function(r){if(r[0].test(d))guess=r[1];});
    var near=all.filter(function(b){
      return b.domain===d||b.tags.some(function(t){return norm(b.title).indexOf(t)>-1;});
    }).slice(0,3);
    near.forEach(function(b){b.tags.forEach(function(t){if(tags.indexOf(t)<0)tags.push(t);});});
    if(!tags.length)tags=[d.split('.')[0]];
    return {category:guess,tags:tags.slice(0,3),near:near.length,dom:d};
  }

  var dialog=$('#addDialog'), current=null;
  function openAdd(){
    current={url:'',title:'',category:'Unsorted',tags:[]};
    $('#addUrl').value='';$('#addTitle').value='';
    $('#addPreview').innerHTML='';
    $('#addPreview').style.display='none';
    if(dialog.showModal)dialog.showModal();else dialog.setAttribute('open','');
    setTimeout(function(){$('#addUrl').focus();},50);
  }
  function preview(){
    var url=$('#addUrl').value.trim();
    if(!url)return;
    if(!/^https?:\/\//i.test(url))url='https://'+url;
    var s=suggest(url);
    current.url=url;current.category=s.category;current.tags=s.tags.slice();
    var d=domain(url);
    s.dup=findDup(url);
    var btn=$('#doSave');
    if(btn)btn.textContent=s.dup?'Add anyway':'Confirm & save';
    $('#addPreview').style.display='flex';
    $('#addPreview').innerHTML=
      
      '<div class="srow"><span class="slabel">Category</span>'+
        ['Finance','Government','Learning','Tools','Unsorted'].map(function(c){
          return '<button class="pill'+(c===s.category?' on':'')+'" data-pick="cat" data-val="'+c+'">'+c+'</button>';
        }).join('')+'</div>'+
      '<div class="srow"><span class="slabel">For</span>'+
        '<input id="addUse" class="taginp" placeholder="e.g. new client kyc" value="'+esc((s.tags||[]).join(', '))+'"></div>'+
      '<div class="srow"><span class="slabel">Tags</span>'+
        s.tags.map(function(t){return '<button class="pill on" data-pick="tag" data-val="'+esc(t)+'">'+esc(t)+'</button>';}).join('')+
        '</div>'+
      (s.dup?'<div class="srow"><span class="slabel">Note</span><span class="why2 dup">'+
        'Already saved as &ldquo;'+esc(s.dup.title)+'&rdquo; &middot; added '+esc(ago(s.dup.addedAt))+
        '</span></div>':'')+
      '<div class="srow"><span class="slabel">Why</span><span class="why2">'+
        (s.near?'closest to '+s.near+' bookmark'+(s.near>1?'s':'')+' you already saved':'new domain for you')+
      '</span></div>';
  }
  function save(){
    var title=($('#addTitle')&&$('#addTitle').value.trim())||current.title||domain(current.url);
    var item={id:'b'+Date.now(),title:title,url:current.url,domain:domain(current.url),folder:current.folder||'',
      description:'',category:current.category,tags:current.tags.slice(),addedAt:new Date().toISOString(),
      visits:0,notes:'',favorite:false};
    state.items.unshift(item);
    render();renderChips();renderSide();persist();
    if(window.AI&&AI.ready())AI.addOne(item);
    closeDialog();
    toast('Saving…');
    if(CONFIG.mode==='sheet'){
      var req=GAS
        ? {method:'POST',body:JSON.stringify({action:'create',token:CONFIG.token,bookmark:item})}
        : {method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(item)};
      fetch(apiUrl(),req)
        .then(function(r){return r.json();})
        .then(function(d){
          if(d&&d.ok===false){
            if(d.error==='duplicate'){toast('Already in the sheet');}
            else if(d.error==='unauthorised'){toast('Saved here only · this build is read-only');}
            else {toast('Saved here only · '+d.error);}
          } else {toast('Saved');}
        })
        .catch(function(){toast('Saved on this device · will retry');});
    }else{
      setTimeout(function(){toast('Saved');},400);
    }
  }
  function closeDialog(){if(dialog.close)dialog.close();else dialog.removeAttribute('open');}

  /* ---------------- detail ---------------- */
  var detailId=null;
  function openDetail(id){
    var b=state.items.filter(function(x){return x.id===id;})[0];if(!b)return;
    detailId=b.id;
    b.visits++;persist();
    $('#drawer').innerHTML=
      '<div class="dhead"><div class="fav" style="width:44px;height:44px;border-radius:11px;font-size:19px;background:'+hue(b.title)+'">'+esc(letter(b.title))+'</div>'+
      '<button class="x" data-act="closeDrawer" aria-label="Close">×</button></div>'+
      '<div class="dtitle">'+esc(b.title)+'</div><div class="ddom">'+esc(b.url)+'</div>'+
      '<div class="dtags">'+b.tags.map(function(t){return '<span class="tag">'+esc(t)+'</span>';}).join('')+'</div>'+
      '<div class="dlabel">Notes</div><div class="dnote">'+esc(b.notes||'No notes yet.')+'</div>'+
      '<div class="dlabel">Added</div><div class="dmeta">'+esc(ago(b.addedAt))+' · '+esc(b.category)+' · '+b.visits+' visits</div>'+
      '<div class="dactions"><button class="btn ghost" data-act="copy">Copy link</button>'+
      '<button class="btn ghost danger" data-act="delete">Delete</button>'+
      '<a class="btn primary" href="'+esc(b.url)+'" target="_blank" rel="noopener noreferrer">Open</a></div>';
    $('#drawer').classList.add('open');
  }
  function closeDrawer(){$('#drawer').classList.remove('open');}
  function removeItem(id){
    state.items=state.items.filter(function(b){return b.id!==id;});
    state.results=state.results?state.results.filter(function(r){return r.it.id!==id;}):null;
    if(window.AI)AI.drop(id);
    persist();closeDrawer();renderSide();renderChips();render();
    toast('Deleted');
    if(CONFIG.mode==='sheet'){
      var dreq=GAS
        ? {method:'POST',body:JSON.stringify({action:'delete',token:CONFIG.token,id:id})}
        : {method:'DELETE',credentials:'include'};
      fetch(apiUrl(id),dreq)
        .catch(function(){toast('Deleted here · sheet not updated');});
    }
  }

  /* ---------------- toast ---------------- */
  function toast(msg){
    var t=document.createElement('div');t.className='toast';
    t.innerHTML='<span class="dot"></span>'+esc(msg);
    $('#toasts').appendChild(t);
    setTimeout(function(){t.style.opacity='0';t.style.transition='opacity .3s';},1600);
    setTimeout(function(){t.remove();},2000);
  }

  /* ---------------- events ---------------- */
  function runSearch(q){
    state.intentAction=null;
    state.q=q;
    $('.search').classList.toggle('has',!!q);
    document.title=q?('Reperio |  Search: '+q):'Reperio |  All Bookmarks';
    if(!q.trim()){state.results=null;render();return;}
    var kw=search(q);
    state.results=kw;render();
    clearTimeout(window.__aiT);
    if(window.AI&&AI.ready()){
      window.__aiT=setTimeout(function(){
        AI.search(state.items,q,kw).then(function(fused){
          if(!fused||state.q!==q)return;
          state.results=fused;render();
        });
      },160);
    }
  }
  var si=$('#search');
  var sh=$('#searchHero');
  if(sh){
    sh.addEventListener('input',function(){
      si.value=sh.value; si.dispatchEvent(new Event('input'));
    });
    sh.addEventListener('keydown',function(e){
      if(e.key==='Enter'){e.preventDefault();si.focus();}
    });
  }
  document.addEventListener('keydown',function(e){
    if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){
      e.preventDefault();var t=document.body.classList.contains('is-home')?$('#searchHero'):si;
      if(t){t.focus();t.select&&t.select();}
    }
  });
  si.addEventListener('input',function(){runSearch(si.value);});
  si.addEventListener('keydown',function(e){if(e.key==='Escape'){si.value='';si.dispatchEvent(new Event('input'));}});

  document.addEventListener('click',function(e){
    var t=e.target.closest('[data-id],[data-act],[data-cat],[data-view],[data-pick],[data-bucket],[data-folder],[data-intent]');
    if(!t)return;
    if(t.classList.contains('chip')){
      state.cat=t.dataset.cat||null;state.results=null;render();renderChips();renderSide();return;
    }
    if(t.classList.contains('navitem')&&t.dataset.cat!==undefined){
      state.cat=t.dataset.cat;state.results=null;render();renderChips();renderSide();return;
    }
    if(t.dataset.intent){
      var a=t.dataset.intent;
      state.intentAction=(state.intentAction===a)?null:a;
      state.results=search(state.q);
      if(state.intentAction){
        state.results=state.results.filter(function(r){return actionsOf(r.it).indexOf(state.intentAction)>-1;});
      }
      render();return;
    }
    if(t.dataset.bucket){
      state.bucket=(state.bucket===t.dataset.bucket)?null:t.dataset.bucket;
      state.cat=null;state.folder=null;state.results=null;render();renderSide();return;
    }
    if(t.dataset.folder!==undefined&&t.classList.contains('navitem')){
      state.folder=(state.folder===t.dataset.folder)?null:t.dataset.folder;
      state.cat=null;state.results=null;render();renderSide();return;
    }
    if(t.dataset.view){state.view=t.dataset.view;state.cat=null;state.folder=null;state.bucket=null;state.results=null;render();renderSide();return;}
    if(t.dataset.id){openDetail(t.dataset.id);return;}
    var act=t.dataset.act;
    if(act==='add'){openAdd();}
    if(act==='import'){openImport();}
    if(act==='reload'){location.reload();}
    if(act==='saveWeb'){openAdd();setTimeout(function(){var u=document.getElementById('addUrl');if(u){u.value=t.dataset.url;u.dispatchEvent(new Event('input'));}},120);return;}
    if(act==='clearSearch'){var si2=$('#search');si2.value='';si2.dispatchEvent(new Event('input'));si2.focus();}
    if(act==='closeDrawer'){closeDrawer();}
    if(act==='copy'){navigator.clipboard&&navigator.clipboard.writeText($('.ddom').textContent).then(function(){toast('Link copied');});}
    if(act==='delete'){
      if(!t.dataset.confirm){t.dataset.confirm='1';t.textContent='Tap again to delete';t.style.color='#ff9b8a';return;}
      removeItem(detailId);
    }
  });

  document.addEventListener('click',function(e){
    var p=e.target.closest('[data-pick]');if(!p)return;
    var v=p.dataset.val, kind=p.dataset.pick;
    if(kind==='cat'){
      current.category=v;
      $$('[data-pick="cat"]').forEach(function(x){x.classList.toggle('on',x===p);});
    }else{
      var i=current.tags.indexOf(v);
      if(i>-1){current.tags.splice(i,1);p.classList.remove('on');}
      else{current.tags.push(v);p.classList.add('on');}
    }
  });

  $('#addUrl').addEventListener('input',function(){clearTimeout(window.__t);window.__t=setTimeout(preview,450);});
  $('#impFile').addEventListener('change',function(){
    var f=this.files&&this.files[0];if(!f)return;
    var rd=new FileReader();
    rd.onload=function(){ $('#impText').value=String(rd.result||''); readImport(); };
    rd.readAsText(f);
  });
  $('#impText').addEventListener('input',function(){clearTimeout(window.__it);window.__it=setTimeout(readImport,400);});
  $('#impGo').addEventListener('click',commitImport);
  $('#impClose').addEventListener('click',function(){var d=$('#importDialog');if(d.close)d.close();else d.removeAttribute('open');});
  document.addEventListener('change',function(e){
    var c=e.target.closest('#impList input[type=checkbox]');if(!c)return;
    var r=imp.rows[+c.dataset.i];if(!r)return;
    r.on=c.checked;renderImport();
  });
  $('#doSave').addEventListener('click',save);
  $('#doCancel').addEventListener('click',closeDialog);
  $('#addForm').addEventListener('submit',function(e){e.preventDefault();save();});
  $('#drawer').addEventListener('click',function(e){if(e.target.id==='drawer')closeDrawer();});
  document.addEventListener('keydown',function(e){if(e.key==='Escape')closeDrawer();});

  function pacedSave(batch,btn,done){
    var i=0,fails=0;
    (function step(){
      if(i>=batch.length){done('Saved '+batch.length+' to the sheet');return;}
      if(fails>4){done('Saved here · sheet stopped accepting writes');return;}
      var it=batch[i++];
      btn.textContent='Saving '+i+'/'+batch.length;
      var req=GAS
        ?{method:'POST',body:JSON.stringify({action:'create',token:CONFIG.token,bookmark:it})}
        :{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(it)};
      fetch(apiUrl(),req).then(function(r){return r.json();}).then(function(d){
        if(d&&d.ok===false&&d.error!=='duplicate')fails++;else fails=0;
      }).catch(function(){fails++;}).then(function(){
        setTimeout(step,2400);
      });
    })();
  }

  /* ---------------- ai ---------------- */
  function bootAI(){
    if(!window.AI)return;
    AI.onStatus(function(st,pct){
      var box=$('.search');
      if(!box)return;
      box.classList.toggle('ai',st==='ready');
      box.title=st==='ready'?'Semantic search on':(st==='loading'?'Loading search model… '+(pct||0)+'%':'');
    });
    var start=function(){ AI.boot(state.items).then(function(){
        if(state.q)runSearch(state.q);
      }).catch(function(){}); };
    if('requestIdleCallback' in window)requestIdleCallback(start,{timeout:2500});
    else setTimeout(start,1500);
  }



  /* ---------------- intent & taxonomy ---------------- */
  var BUCKETS = [
    {id:'kyc',      name:'KYC & Onboarding',      re:/(kyc|kra\b|cvl|camskra|ndml|nsekra|karvykra|pan\b|aadhaar|ckyc|re-?kyc)/i},
    {id:'transact', name:'Transactions',          re:/(star\s*mf|bse|nse\b|nmfii|mfu\b|mf\s*utilit|order|purchase|redeem|switch|\bsip\b|stp\b|swp\b|broker)/i},
    {id:'portfolio',name:'Portfolio & RTA',       re:/(mfcentral|cams|kfin|karvy|rta\b|folio|nav\b|holding|portfolio|mailback)/i},
    {id:'comply',   name:'Registration & Compliance', re:/(amfi|arn\b|nism|sebi|euin|empanel|compliance|circular)/i},
    {id:'statement',name:'Statements & Reports',  re:/(statement|report|status|summary|ledger|reconcil)/i},
    {id:'software', name:'Software & Portals',    re:/(software|login|portal|funds2000|fundsnet|leadsquared|crm|dashboard)/i},
    {id:'product',  name:'Other Products',        re:/(\bfd\b|fixed deposit|insurance|star health|gold|goldee|bond|nsc|ppf)/i},
    {id:'personal', name:'Personal & Government', re:/(court|child|school|gov\b|govt|sunwai|jan\s*sunwai|municipal|tax)/i}
  ];
  var ACTIONS = [
    {id:'status',   label:'Check status',   re:/(status|inquiry|enquiry|track|verify status|check)/i},
    {id:'apply',    label:'Apply / open',   re:/(apply|open|book|start|register|new\s+\w+|invest|buy)/i},
    {id:'rates',    label:'Rates',          re:/(rate|interest|yield|return|comparison|compare)/i},
    {id:'validate', label:'Validate / re-KYC', re:/(validate|verif|re-?kyc|modif|update kyc)/i},
    {id:'login',    label:'Login',          re:/(login|sign\s*in|log\s*in|user\s*id)/i},
    {id:'download', label:'Download',       re:/(download|statement|pdf|export)/i}
  ];
  function textOf(b){
    return ((b.title||'')+' '+(b.description||'')+' '+(b.folder||'')+' '+
            (b.tags||[]).join(' ')+' '+(b.category||'')+' '+(b.domain||'')+' '+(b.url||''));
  }
  function bucketOf(b){
    var t=textOf(b);
    for(var i=0;i<BUCKETS.length;i++){ if(BUCKETS[i].re.test(t)) return BUCKETS[i]; }
    return null;
  }
  function actionsOf(b){
    var t=textOf(b), out=[];
    ACTIONS.forEach(function(a){ if(a.re.test(t)) out.push(a.id); });
    return out;
  }
  function topicIn(q){
    var t=norm(q);
    if(/\bkyc\b|re-?kyc|know your customer/.test(t))return 'kyc';
    if(/\bfd\b|fixed deposit|term deposit/.test(t))return 'fd';
    if(/\bsip\b|systematic/.test(t))return 'sip';
    if(/\bpan\b/.test(t))return 'pan';
    return null;
  }
  function actionIn(q){
    var t=norm(q);
    if(/status|inquiry|enquiry|track|check/.test(t))return 'status';
    if(/rate|interest|yield/.test(t))return 'rates';
    if(/apply|open|book|start|invest|buy/.test(t))return 'apply';
    if(/validat|verif|re-?kyc/.test(t))return 'validate';
    if(/login|sign in|log in/.test(t))return 'login';
    return null;
  }

  /* ---------------- bulk import ---------------- */
  var imp = {rows:[], busy:false};

  function parseImport(text){
    var out=[];
    if(/<a\s/i.test(text) && /<dl/i.test(text)){
      try{
        var doc=new DOMParser().parseFromString(text,'text/html');
        var pending=null;
        var walk=function(node,folder){
          var kids=node.children||[];
          for(var i=0;i<kids.length;i++){
            var el=kids[i], tag=el.tagName;
            if(tag==='H3'){
              pending=(el.textContent||'').replace(/\s+/g,' ').trim();
            }else if(tag==='DL'){
              var name=pending||folder; pending=null; walk(el,name);
            }else if(tag==='A'){
              var href=el.getAttribute('href')||'';
              if(/^https?:\/\//i.test(href))out.push({title:(el.textContent||'').trim(),url:href,folder:folder});
            }else if(el.children&&el.children.length){
              walk(el,folder);
            }
          }
        };
        walk(doc.body||doc.documentElement,'');
      }catch(e){}
    }
    if(!out.length){
      text.split(/\r?\n/).forEach(function(line){
        line=line.trim(); if(!line)return;
        var m=line.match(/https?:\/\/[^\s<>"]+/);
        if(!m)return;
        var title=line.replace(m[0],'').replace(/^[\s\-–—|]+|[\s\-–—|]+$/g,'').trim();
        out.push({title:title,url:m[0],folder:''});
      });
    }
    return out;
  }

  function tagFromText(text,folder){
    var tk={},words=norm(text).split(' ').filter(function(w){return w.length>2&&!STOP[w];});
    words.forEach(function(w){tk[w]=1;});
    var score={},catScore={};
    state.items.forEach(function(b){
      var bt=norm(b.title+' '+(b.description||'')).split(' ');
      var hit=0;
      for(var i=0;i<bt.length;i++){if(tk[bt[i]])hit++;}
      if(!hit)return;
      (b.tags||[]).forEach(function(t){score[t]=(score[t]||0)+hit;});
      catScore[b.category]=(catScore[b.category]||0)+hit;
    });
    var tags=Object.keys(score).sort(function(a,b){return score[b]-score[a];}).slice(0,3);
    var f=String(folder||'').toLowerCase().replace(/[^\w\s]/g,' ').replace(/\s+/g,' ').trim();
    var generic={'new folder':1,'bookmarks bar':1,'other bookmarks':1,'imported':1,'bookmarks':1,'':1};
    if(f&&f.length<22&&!generic[f]&&tags.indexOf(f)<0)tags.unshift(f);
    if(!tags.length){
      var host=domainOfSafe(urlish(text)).split('.')[0];
      if(host&&host.length>2&&['www','mail','drive','docs','accounts','support','login'].indexOf(host)<0)tags.push(host);
    }

    var cat=Object.keys(catScore).sort(function(a,b){return catScore[b]-catScore[a];})[0];
    if(!cat)cat=guessCategory(domainOfSafe(urlish(text)));
    if(!cat||cat==='Unsorted')cat=guessCategory(f||domainOfSafe(urlish(text)));
    return {tags:tags.slice(0,3),category:cat||'Unsorted'};
  }
  function urlish(t){var m=String(t).match(/https?:\/\/[^\s]+/);return m?m[0]:'';}
  function domainOfSafe(u){return u?domain(u):'';}
  function guessCategory(d){
    d=(d||'').toLowerCase();
    if(/(^|\b)(rti|gov|uidai|incometax|passport|aadhaar|pan\b|mca|gst\b|epfo)/.test(d))return 'Government';
    if(/(mf\b|mutual|sip|folio|kra|kyc|cams|kfintech|nse|bse|demat|broker|fund|bank|groww|zerodha|cibil|cleartax|angel|sbi|hdfc|icici|axis|kotak|paytm|phonepe|invest)/.test(d))return 'Finance';
    if(/(mozilla|docs|developer|varsity|github|stack|tutorial|learn)/.test(d))return 'Learning';
    if(/(tool|software|excel|pdf|convert)/.test(d))return 'Tools';
    return 'Unsorted';
  }

  function analyseImport(raw){
    var seen={},rows=[];
    state.items.forEach(function(b){seen[normUrl(b.url)]=b;});
    raw.forEach(function(r){
      var k=normUrl(r.url);
      var dup=seen[k]||null;
      if(!dup){
        var t=tagFromText(r.title+' '+r.url,r.folder);
        var fld=r.folder||'';
        if(/^(bookmarks bar|other bookmarks|bookmarks)$/i.test(fld.trim()))fld='';
        rows.push({title:r.title||domain(r.url),url:r.url,domain:domain(r.url),folder:fld,
                   tags:t.tags,category:t.category,dup:null,on:true});
        seen[k]={title:rows[rows.length-1].title,url:r.url};
      }else{
        rows.push({title:r.title||dup.title,url:r.url,domain:domain(r.url),folder:r.folder||'',
                   tags:[],category:dup.category||'Unsorted',dup:dup,on:false});
      }
    });
    return rows;
  }

  function renderImport(){
    var box=$('#impList');
    var fresh=imp.rows.filter(function(r){return !r.dup;});
    var dups=imp.rows.filter(function(r){return r.dup;});
    var picked=fresh.filter(function(r){return r.on;}).length;
    $('#impStats').innerHTML=
      '<b>'+imp.rows.length+'</b> found &middot; <b>'+fresh.length+'</b> new &middot; '+
      '<b>'+dups.length+'</b> already saved';
    $('#impGo').textContent='Add '+picked+' bookmark'+(picked===1?'':'s');
    $('#impGo').disabled=picked===0;
    if(!imp.rows.length){box.innerHTML='<div class="impempty">Nothing recognised yet. Pick a file or paste some links.</div>';return;}
    box.innerHTML=imp.rows.slice(0,400).map(function(r,i){
      var chips=r.tags.map(function(t){return '<span class="tag">'+esc(t)+'</span>';}).join('');
      return '<label class="improw'+(r.dup?' isdup':'')+'">'+
        '<input type="checkbox" data-i="'+i+'"'+(r.on?' checked':'')+(r.dup?' disabled':'')+'>'+
        '<span class="impbody"><span class="imptitle">'+esc(r.title)+'</span>'+
        '<span class="impdom">'+esc(r.domain)+(r.folder?' &middot; '+esc(r.folder):'')+(r.dup?' &middot; already saved':' &middot; '+esc(r.category))+'</span></span>'+
        '<span class="imptags">'+chips+'</span></label>';
    }).join('');
  }

  function openImport(){
    imp.rows=[];
    $('#impFile').value='';$('#impText').value='';
    $('#impStats').textContent='';
    $('#impList').innerHTML='<div class="impempty">Pick your Chrome bookmarks file, or paste links below.</div>';
    $('#impGo').textContent='Add 0 bookmarks';$('#impGo').disabled=true;
    var d=$('#importDialog');
    if(d.showModal)d.showModal();else d.setAttribute('open','');
  }
  function readImport(){
    var raw=parseImport($('#impText').value||'');
    imp.rows=analyseImport(raw);
    renderImport();
  }

  function commitImport(){
    if(imp.busy)return;
    var picked=imp.rows.filter(function(r){return r.on&&!r.dup;});
    if(!picked.length)return;
    imp.busy=true;
    var btn=$('#impGo');
    btn.textContent='Adding '+picked.length+'…';

    var batch=picked.map(function(r,i){
      return {id:'b'+Date.now()+'-'+i,title:r.title,url:r.url,domain:r.domain,folder:r.folder||'',
        description:'',category:r.category,tags:r.tags.slice(),addedAt:new Date().toISOString(),
        visits:0,notes:'',favorite:false};
    });

    batch.forEach(function(it){
      state.items.unshift(it);
      if(window.AI&&AI.ready())AI.addOne(it);
    });
    persist();renderSide();renderChips();render();

    function done(msg){
      imp.busy=false;
      var d=$('#importDialog');if(d.close)d.close();else d.removeAttribute('open');
      toast(msg);
    }

    if(CONFIG.mode!=='sheet'){done(batch.length+' bookmark'+(batch.length===1?'':'s')+' added');return;}

    var url=GAS?apiUrl():(CONFIG.apiBase||'')+'/api/seed';
    var req=GAS
      ?{method:'POST',body:JSON.stringify({action:'seed',token:CONFIG.token,bookmarks:batch})}
      :{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({bookmarks:batch})};

    btn.textContent='Saving to sheet…';
    fetch(url,req).then(function(r){
      if(r.status===404||r.status===405)throw new Error('no_bulk_route');
      return r.json();
    }).then(function(d){
      if(d&&d.ok)done((d.added||batch.length)+' bookmark'+((d.added||batch.length)===1?'':'s')+' added');
      else if(d&&d.error==='unauthorised')done('Added here · this build is read-only');
      else throw new Error(d&&d.error||'failed');
    }).catch(function(){
      pacedSave(batch,btn,done);
    });
  }

  function pacedSave(batch,btn,done){
    var i=0,fails=0;
    (function step(){
      if(i>=batch.length){done('Saved '+batch.length+' to the sheet');return;}
      if(fails>4){done('Saved here · sheet stopped accepting writes');return;}
      var it=batch[i++];
      btn.textContent='Saving '+i+'/'+batch.length;
      var req=GAS
        ?{method:'POST',body:JSON.stringify({action:'create',token:CONFIG.token,bookmark:it})}
        :{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(it)};
      fetch(apiUrl(),req).then(function(r){return r.json();}).then(function(d){
        if(d&&d.ok===false&&d.error!=='duplicate')fails++;else fails=0;
      }).catch(function(){fails++;}).then(function(){
        setTimeout(step,2400);
      });
    })();
  }

  /* ---------------- ai ---------------- */
  function bootAI(){
    if(!window.AI)return;
    AI.onStatus(function(st,pct){
      var box=$('.search');
      if(!box)return;
      box.classList.toggle('ai',st==='ready');
      box.title=st==='ready'?'Semantic search on':(st==='loading'?'Loading search model… '+(pct||0)+'%':'');
    });
    var start=function(){ AI.boot(state.items).then(function(){
        if(state.q)runSearch(state.q);
      }).catch(function(){}); };
    if('requestIdleCallback' in window)requestIdleCallback(start,{timeout:2500});
    else setTimeout(start,1500);
  }



  /* ---------------- intent & taxonomy ---------------- */
  var BUCKETS = [
    {id:'kyc',      name:'KYC & Onboarding',      re:/(kyc|kra\b|cvl|camskra|ndml|nsekra|karvykra|pan\b|aadhaar|ckyc|re-?kyc)/i},
    {id:'transact', name:'Transactions',          re:/(star\s*mf|bse|nse\b|nmfii|mfu\b|mf\s*utilit|order|purchase|redeem|switch|\bsip\b|stp\b|swp\b|broker)/i},
    {id:'portfolio',name:'Portfolio & RTA',       re:/(mfcentral|cams|kfin|karvy|rta\b|folio|nav\b|holding|portfolio|mailback)/i},
    {id:'comply',   name:'Registration & Compliance', re:/(amfi|arn\b|nism|sebi|euin|empanel|compliance|circular)/i},
    {id:'statement',name:'Statements & Reports',  re:/(statement|report|status|summary|ledger|reconcil)/i},
    {id:'software', name:'Software & Portals',    re:/(software|login|portal|funds2000|fundsnet|leadsquared|crm|dashboard)/i},
    {id:'product',  name:'Other Products',        re:/(\bfd\b|fixed deposit|insurance|star health|gold|goldee|bond|nsc|ppf)/i},
    {id:'personal', name:'Personal & Government', re:/(court|child|school|gov\b|govt|sunwai|jan\s*sunwai|municipal|tax)/i}
  ];
  var ACTIONS = [
    {id:'status',   label:'Check status',   re:/(status|inquiry|enquiry|track|verify status|check)/i},
    {id:'apply',    label:'Apply / open',   re:/(apply|open|book|start|register|new\s+\w+|invest|buy)/i},
    {id:'rates',    label:'Rates',          re:/(rate|interest|yield|return|comparison|compare)/i},
    {id:'validate', label:'Validate / re-KYC', re:/(validate|verif|re-?kyc|modif|update kyc)/i},
    {id:'login',    label:'Login',          re:/(login|sign\s*in|log\s*in|user\s*id)/i},
    {id:'download', label:'Download',       re:/(download|statement|pdf|export)/i}
  ];
  function textOf(b){
    return ((b.title||'')+' '+(b.description||'')+' '+(b.folder||'')+' '+
            (b.tags||[]).join(' ')+' '+(b.category||'')+' '+(b.domain||'')+' '+(b.url||''));
  }
  function bucketOf(b){
    var t=textOf(b);
    for(var i=0;i<BUCKETS.length;i++){ if(BUCKETS[i].re.test(t)) return BUCKETS[i]; }
    return null;
  }
  function actionsOf(b){
    var t=textOf(b), out=[];
    ACTIONS.forEach(function(a){ if(a.re.test(t)) out.push(a.id); });
    return out;
  }
  function topicIn(q){
    var t=norm(q);
    if(/\bkyc\b|re-?kyc|know your customer/.test(t))return 'kyc';
    if(/\bfd\b|fixed deposit|term deposit/.test(t))return 'fd';
    if(/\bsip\b|systematic/.test(t))return 'sip';
    if(/\bpan\b/.test(t))return 'pan';
    return null;
  }
  function actionIn(q){
    var t=norm(q);
    if(/status|inquiry|enquiry|track|check/.test(t))return 'status';
    if(/rate|interest|yield/.test(t))return 'rates';
    if(/apply|open|book|start|invest|buy/.test(t))return 'apply';
    if(/validat|verif|re-?kyc/.test(t))return 'validate';
    if(/login|sign in|log in/.test(t))return 'login';
    return null;
  }

  /* ---------------- bulk import ---------------- */
  var imp = {rows:[], busy:false};

  function parseImport(text){
    var out=[];
    if(/<a\s/i.test(text) && /<dl/i.test(text)){
      try{
        var doc=new DOMParser().parseFromString(text,'text/html');
        var pending=null;
        var walk=function(node,folder){
          var kids=node.children||[];
          for(var i=0;i<kids.length;i++){
            var el=kids[i], tag=el.tagName;
            if(tag==='H3'){
              pending=(el.textContent||'').replace(/\s+/g,' ').trim();
            }else if(tag==='DL'){
              var name=pending||folder; pending=null; walk(el,name);
            }else if(tag==='A'){
              var href=el.getAttribute('href')||'';
              if(/^https?:\/\//i.test(href))out.push({title:(el.textContent||'').trim(),url:href,folder:folder});
            }else if(el.children&&el.children.length){
              walk(el,folder);
            }
          }
        };
        walk(doc.body||doc.documentElement,'');
      }catch(e){}
    }
    if(!out.length){
      text.split(/\r?\n/).forEach(function(line){
        line=line.trim(); if(!line)return;
        var m=line.match(/https?:\/\/[^\s<>"]+/);
        if(!m)return;
        var title=line.replace(m[0],'').replace(/^[\s\-–—|]+|[\s\-–—|]+$/g,'').trim();
        out.push({title:title,url:m[0],folder:''});
      });
    }
    return out;
  }

  function tagFromText(text,folder){
    var tk={},words=norm(text).split(' ').filter(function(w){return w.length>2&&!STOP[w];});
    words.forEach(function(w){tk[w]=1;});
    var score={},catScore={};
    state.items.forEach(function(b){
      var bt=norm(b.title+' '+(b.description||'')).split(' ');
      var hit=0;
      for(var i=0;i<bt.length;i++){if(tk[bt[i]])hit++;}
      if(!hit)return;
      (b.tags||[]).forEach(function(t){score[t]=(score[t]||0)+hit;});
      catScore[b.category]=(catScore[b.category]||0)+hit;
    });
    var tags=Object.keys(score).sort(function(a,b){return score[b]-score[a];}).slice(0,3);
    var f=String(folder||'').toLowerCase().replace(/[^\w\s]/g,' ').replace(/\s+/g,' ').trim();
    var generic={'new folder':1,'bookmarks bar':1,'other bookmarks':1,'imported':1,'bookmarks':1,'':1};
    if(f&&f.length<22&&!generic[f]&&tags.indexOf(f)<0)tags.unshift(f);
    if(!tags.length){
      var host=domainOfSafe(urlish(text)).split('.')[0];
      if(host&&host.length>2&&['www','mail','drive','docs','accounts','support','login'].indexOf(host)<0)tags.push(host);
    }

    var cat=Object.keys(catScore).sort(function(a,b){return catScore[b]-catScore[a];})[0];
    if(!cat)cat=guessCategory(domainOfSafe(urlish(text)));
    if(!cat||cat==='Unsorted')cat=guessCategory(f||domainOfSafe(urlish(text)));
    return {tags:tags.slice(0,3),category:cat||'Unsorted'};
  }
  function urlish(t){var m=String(t).match(/https?:\/\/[^\s]+/);return m?m[0]:'';}
  function domainOfSafe(u){return u?domain(u):'';}
  function guessCategory(d){
    d=(d||'').toLowerCase();
    if(/(^|\b)(rti|gov|uidai|incometax|passport|aadhaar|pan\b|mca|gst\b|epfo)/.test(d))return 'Government';
    if(/(mf\b|mutual|sip|folio|kra|kyc|cams|kfintech|nse|bse|demat|broker|fund|bank|groww|zerodha|cibil|cleartax|angel|sbi|hdfc|icici|axis|kotak|paytm|phonepe|invest)/.test(d))return 'Finance';
    if(/(mozilla|docs|developer|varsity|github|stack|tutorial|learn)/.test(d))return 'Learning';
    if(/(tool|software|excel|pdf|convert)/.test(d))return 'Tools';
    return 'Unsorted';
  }

  function analyseImport(raw){
    var seen={},rows=[];
    state.items.forEach(function(b){seen[normUrl(b.url)]=b;});
    raw.forEach(function(r){
      var k=normUrl(r.url);
      var dup=seen[k]||null;
      if(!dup){
        var t=tagFromText(r.title+' '+r.url,r.folder);
        var fld=r.folder||'';
        if(/^(bookmarks bar|other bookmarks|bookmarks)$/i.test(fld.trim()))fld='';
        rows.push({title:r.title||domain(r.url),url:r.url,domain:domain(r.url),folder:fld,
                   tags:t.tags,category:t.category,dup:null,on:true});
        seen[k]={title:rows[rows.length-1].title,url:r.url};
      }else{
        rows.push({title:r.title||dup.title,url:r.url,domain:domain(r.url),folder:r.folder||'',
                   tags:[],category:dup.category||'Unsorted',dup:dup,on:false});
      }
    });
    return rows;
  }

  function renderImport(){
    var box=$('#impList');
    var fresh=imp.rows.filter(function(r){return !r.dup;});
    var dups=imp.rows.filter(function(r){return r.dup;});
    var picked=fresh.filter(function(r){return r.on;}).length;
    $('#impStats').innerHTML=
      '<b>'+imp.rows.length+'</b> found &middot; <b>'+fresh.length+'</b> new &middot; '+
      '<b>'+dups.length+'</b> already saved';
    $('#impGo').textContent='Add '+picked+' bookmark'+(picked===1?'':'s');
    $('#impGo').disabled=picked===0;
    if(!imp.rows.length){box.innerHTML='<div class="impempty">Nothing recognised yet. Pick a file or paste some links.</div>';return;}
    box.innerHTML=imp.rows.slice(0,400).map(function(r,i){
      var chips=r.tags.map(function(t){return '<span class="tag">'+esc(t)+'</span>';}).join('');
      return '<label class="improw'+(r.dup?' isdup':'')+'">'+
        '<input type="checkbox" data-i="'+i+'"'+(r.on?' checked':'')+(r.dup?' disabled':'')+'>'+
        '<span class="impbody"><span class="imptitle">'+esc(r.title)+'</span>'+
        '<span class="impdom">'+esc(r.domain)+(r.folder?' &middot; '+esc(r.folder):'')+(r.dup?' &middot; already saved':' &middot; '+esc(r.category))+'</span></span>'+
        '<span class="imptags">'+chips+'</span></label>';
    }).join('');
  }

  function openImport(){
    imp.rows=[];
    $('#impFile').value='';$('#impText').value='';
    $('#impStats').textContent='';
    $('#impList').innerHTML='<div class="impempty">Pick your Chrome bookmarks file, or paste links below.</div>';
    $('#impGo').textContent='Add 0 bookmarks';$('#impGo').disabled=true;
    var d=$('#importDialog');
    if(d.showModal)d.showModal();else d.setAttribute('open','');
  }
  function readImport(){
    var raw=parseImport($('#impText').value||'');
    imp.rows=analyseImport(raw);
    renderImport();
  }

  function commitImport(){
    if(imp.busy)return;
    var picked=imp.rows.filter(function(r){return r.on&&!r.dup;});
    if(!picked.length)return;
    imp.busy=true;
    $('#impGo').textContent='Adding…';
    var i=0,added=0;
    (function step(){
      if(i>=picked.length){
        imp.busy=false;
        persist();renderSide();renderChips();render();
        var d=$('#importDialog');if(d.close)d.close();else d.removeAttribute('open');
        toast(added+' bookmark'+(added===1?'':'s')+' added');
        return;
      }
      var r=picked[i++];
      var item={id:'b'+Date.now()+'-'+i,title:r.title,url:r.url,domain:r.domain,folder:r.folder||'',
        description:'',category:r.category,tags:r.tags.slice(),addedAt:new Date().toISOString(),
        visits:0,notes:'',favorite:false};
      state.items.unshift(item);
      added++;
      if(window.AI&&AI.ready())AI.addOne(item);
      if(CONFIG.mode==='sheet'){
        var ireq=GAS
          ?{method:'POST',body:JSON.stringify({action:'create',token:CONFIG.token,bookmark:item})}
          :{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(item)};
        fetch(apiUrl(),ireq).catch(function(){});
      }
      $('#impGo').textContent='Adding '+i+'/'+picked.length;
      setTimeout(step,0);
    })();
  }

  /* ---------------- boot ---------------- */
  load().then(function(items){
    state.items=items.map(normalise);
    renderSide();renderChips();render();
    bootAI();
  }).catch(function(err){
    console.error('Reperio: could not load bookmarks —', err);
    document.body.classList.add('is-empty');
    renderSide();renderChips();
    $('#list').className='';
    $('#list').innerHTML='<div class="emptywrap">'+
      '<div class="bookanim" aria-hidden="true"><span class="ring"></span><span class="ring"></span><span class="ring"></span><span class="ribbon"></span></div>'+
      '<h3>Couldn&rsquo;t reach your bookmarks</h3>'+
      '<p>Give it a moment and try again.</p>'+
      '<button class="btn primary" data-act="reload">Try again</button></div>';
  });
})();
