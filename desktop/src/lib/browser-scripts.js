'use strict';
// Piece 66: JS injected into the guest page for real web actions.
// Locator choice itself is pure (WebActions.pickLocator); these scripts only collect
// candidates and act on the exact candidate id that was picked.

function collectCandidates(action, target) {
  const sel = action === 'click'
    ? 'button,a[href],[role="button"],[role="link"],input[type="submit"],input[type="button"],input[type="image"],input[type="reset"],input[type="radio"],input[type="checkbox"],select,[role="checkbox"],summary'
    : action === 'select_option'
      ? 'select'
      : action === 'toggle_checkbox'
        ? 'input[type="checkbox"],[role="checkbox"]'
        : 'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="image"]):not([type="radio"]):not([type="checkbox"]):not([type="reset"]),textarea,[contenteditable="true"]';
  return `(function(target,action){try{
    var clean=function(s){return String(s==null?'':s).replace(/\\s+/g,' ').trim();};
    var vis=function(el){try{var r=el.getBoundingClientRect();var st=getComputedStyle(el);return r.width>0&&r.height>0&&st.visibility!=='hidden'&&st.display!=='none'&&st.opacity!=='0';}catch(e){return false;}};
    var txt=function(el){return clean(el.innerText||el.textContent||'');};
    var labelFor=function(el){
      if(el.id){try{var l=document.querySelector('label[for="'+CSS.escape(el.id)+'"]');if(l){var t=txt(l);if(t)return t;}}catch(e){}}
      var anc=el.closest?el.closest('label'):null;if(anc){var at=txt(anc);if(at)return at;}
      var lb=el.getAttribute&&el.getAttribute('aria-labelledby');
      if(lb){var parts=lb.split(/\\s+/).map(function(id){var n=document.getElementById(id);return n?txt(n):'';}).filter(Boolean);if(parts.length)return parts.join(' ');}
      return '';
    };
    var els=Array.prototype.slice.call(document.querySelectorAll(${JSON.stringify(sel)}));
    var out=[];
    for(var i=0;i<els.length&&out.length<120;i++){
      var el=els[i];var tag=el.tagName.toLowerCase();var type=(el.getAttribute('type')||'').toLowerCase();
      var lab=action==='click'?(txt(el)||((type==='submit'||type==='button'||type==='reset')?clean(el.value):'')||clean(el.getAttribute('title'))):labelFor(el);
      if(type==='checkbox'||type==='radio'){var lf=labelFor(el);if(lf)lab=lf;}
      var visible=vis(el);
      if(!visible&&(type==='checkbox'||type==='radio')&&lab){try{var r=el.getBoundingClientRect();visible=!!(el.labels&&el.labels.length);}catch(e){}}
      if(!visible)continue;
      var css=false;try{if(target)css=!!el.matches(target);}catch(e){css=false;}
      var card=el.closest?el.closest('a'):null;
      var c={rid:i,tag:tag,type:type,label:clean(lab),aria:clean(el.getAttribute('aria-label')),placeholder:clean(el.getAttribute('placeholder')),name:clean(el.getAttribute('name')),id:clean(el.id),cssMatch:css,visible:true,inForm:!!el.form,href:el.href||(card?card.href:'')||'',isPassword:type==='password',text:txt(el).slice(0,120)};
      el.setAttribute('data-rook-candidate',String(i));
      out.push(c);
    }
    return JSON.stringify(out);
  }catch(e){return JSON.stringify({error:String(e&&e.message||e)});}})(${JSON.stringify(String(target || ''))}, ${JSON.stringify(String(action || ''))})`;
}

function actOnCandidate(kind, rid, payload) {
  const extra = payload == null ? {} : payload;
  return `(function(kind,rid,payload){try{
    var el=document.querySelector('[data-rook-candidate="'+rid+'"]');
    if(!el)return JSON.stringify({ok:false,text:'Error: that element is no longer on the page.'});
    var clean=function(s){return String(s==null?'':s).replace(/\\s+/g,' ').trim();};
    var txt=function(x){return clean(x.innerText||x.textContent||'');};
    try{el.scrollIntoView({block:'center',inline:'center'});}catch(e){}
    var label=txt(el)||clean(el.value||el.getAttribute('aria-label')||'');
    if(kind==='click'){el.click();return JSON.stringify({ok:true,label:label});}
    if(kind==='type_into'){
      var value=String(payload&&payload.text!=null?payload.text:'');
      if(el.isContentEditable){el.focus();el.textContent=value;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}
      else{
        el.focus();
        var proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
        var desc=Object.getOwnPropertyDescriptor(proto,'value');
        if(desc&&desc.set)desc.set.call(el,value);else el.value=value;
        el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
      }
      return JSON.stringify({ok:true,label:label,value:el.isContentEditable?value:el.value});
    }
    if(kind==='select_option'){
      var want=String(payload&&payload.option!=null?payload.option:'').replace(/\\s+/g,' ').trim().toLowerCase();
      var opts=Array.prototype.slice.call(el.options||[]);
      var pick=opts.filter(function(o){return clean(o.textContent).toLowerCase()===want;})[0]||opts.filter(function(o){return String(o.value).toLowerCase()===want;})[0];
      if(!pick)return JSON.stringify({ok:false,text:'Error: that select box has no option called "'+String(payload&&payload.option!=null?payload.option:'')+'".'});
      el.value=pick.value;pick.selected=true;
      el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
      return JSON.stringify({ok:true,label:clean(pick.textContent),value:clean(pick.textContent)});
    }
    if(kind==='toggle_checkbox'){
      var wantOn=!!(payload&&payload.checked);
      var isOn=el.tagName==='INPUT'?!!el.checked:el.getAttribute('aria-checked')==='true';
      if(isOn!==wantOn){el.click();}
      var nowOn=el.tagName==='INPUT'?!!el.checked:el.getAttribute('aria-checked')==='true';
      return JSON.stringify({ok:true,label:label,checked:nowOn});
    }
    return JSON.stringify({ok:false,text:'Error: unknown page action.'});
  }catch(e){return JSON.stringify({ok:false,text:'Error: '+String(e&&e.message||e)});}})( ${JSON.stringify(kind)}, ${Number(rid) || 0}, ${JSON.stringify(extra)})`;
}

function scrollPage(direction) {
  return `(function(dir){try{
    var d=String(dir||'down').toLowerCase();
    var h=window.innerHeight||600;
    if(d==='top')window.scrollTo(0,0);
    else if(d==='bottom')window.scrollTo(0,document.body?document.body.scrollHeight:document.documentElement.scrollHeight);
    else if(d==='up')window.scrollBy(0,-Math.round(h*0.8));
    else window.scrollBy(0,Math.round(h*0.8));
    var max=Math.max(0,(document.documentElement.scrollHeight||0)-(window.innerHeight||0));
    return JSON.stringify({ok:true,y:Math.round(window.scrollY||0),max:max});
  }catch(e){return JSON.stringify({ok:false,text:'Error: '+String(e&&e.message||e)});}})(${JSON.stringify(String(direction || 'down'))})`;
}

function readPage() {
  return `(function(){try{
    var clean=function(s){return String(s==null?'':s).replace(/\\s+/g,' ').trim();};
    var vis=function(el){try{var r=el.getBoundingClientRect();var st=getComputedStyle(el);return r.width>0&&r.height>0&&st.visibility!=='hidden'&&st.display!=='none';}catch(e){return false;}};
    var labelFor=function(el){
      if(el.id){try{var l=document.querySelector('label[for="'+CSS.escape(el.id)+'"]');if(l){var t=clean(l.innerText||l.textContent);if(t)return t;}}catch(e){}}
      var anc=el.closest?el.closest('label'):null;if(anc){var at=clean(anc.innerText||anc.textContent);if(at)return at;}
      var lb=el.getAttribute&&el.getAttribute('aria-labelledby');
      if(lb){var parts=lb.split(/\\s+/).map(function(id){var n=document.getElementById(id);return n?clean(n.innerText||n.textContent):'';}).filter(Boolean);if(parts.length)return parts.join(' ');}
      return '';
    };
    var fields=[];var elList=document.querySelectorAll('input,textarea,select,[contenteditable="true"]');
    for(var i=0;i<elList.length;i++){
      var el=elList[i];var tag=el.tagName.toLowerCase();var type=clean(el.getAttribute('type')).toLowerCase()||(tag==='select'?'select':tag==='textarea'?'textarea':'text');
      if(type==='hidden'||!vis(el))continue;
      var lab=labelFor(el)||clean(el.getAttribute('aria-label'));
      var f={label:lab,placeholder:clean(el.getAttribute('placeholder')),name:clean(el.getAttribute('name')),id:clean(el.id),type:type};
      if(type==='checkbox'||type==='radio')f.checked=!!el.checked;
      else if(type==='select'){var so=el.options[el.selectedIndex];f.value=so?clean(so.textContent):'';}
      else if(type!=='password')f.value=clean(el.value||'');
      fields.push(f);
    }
    var buttons=[];var bList=document.querySelectorAll('button,input[type="submit"],input[type="button"],input[type="reset"],[role="button"]');
    for(var bi=0;bi<bList.length;bi++){var be=bList[bi];if(!vis(be))continue;var bl=clean(be.innerText||be.textContent)||clean(be.value)||clean(be.getAttribute('aria-label'));if(bl&&buttons.indexOf(bl)<0)buttons.push(bl);}
    var links=[];var lList=document.querySelectorAll('a[href]');
    for(var li=0;li<lList.length;li++){var le=lList[li];if(!vis(le))continue;var ll=clean(le.innerText||le.textContent)||clean(le.getAttribute('aria-label'))||clean(le.href);if(ll&&links.indexOf(ll)<0)links.push(ll);}
    var text=document.body?String(document.body.innerText||''):'';
    var hasPassword=!!document.querySelector('input[type="password"]');
    var cap=!!document.querySelector('iframe[src*="recaptcha"],iframe[src*="hcaptcha"],.g-recaptcha,.h-captcha,[data-sitekey],#captcha,.captcha,input[name*="captcha" i]');
    return JSON.stringify({url:location.href,title:document.title||'',text:text,fields:fields.slice(0,60),buttons:buttons.slice(0,40),links:links.slice(0,60),hasPassword:hasPassword,hasCaptcha:cap});
  }catch(e){return JSON.stringify({error:String(e&&e.message||e)});}})()`;
}

function clearMarks() {
  return `(function(){try{var els=document.querySelectorAll('[data-rook-candidate]');for(var i=0;i<els.length;i++)els[i].removeAttribute('data-rook-candidate');return 'ok';}catch(e){return 'ok';}})()`;
}

module.exports = { collectCandidates, actOnCandidate, scrollPage, readPage, clearMarks };
