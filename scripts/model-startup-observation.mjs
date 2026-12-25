// Playwright installs this in each new document, including full navigations.
export function observeStartup(preparationTimeoutMs) {
  window.portfolioStartupPhases=[];window.portfolioStartupDeadlines=[];
  const phases=new MutationObserver(records=>records.forEach(record=>{
    if(record.target.matches?.('[data-model-startup]'))window.portfolioStartupPhases.push(record.target.dataset.startup);
  }));
  phases.observe(document,{subtree:true,attributes:true,attributeFilter:['data-startup']});
  const nativeTimeout=window.setTimeout.bind(window);
  window.setTimeout=(callback,delay,...args)=>{
    if(delay===preparationTimeoutMs)window.portfolioStartupDeadlines.push(callback);
    return nativeTimeout(callback,delay,...args);
  };
  const nativeContext=HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext=function(type,...args){
    // Only model canvases count towards the startup context total.
    if(typeof type==='string'&&type.startsWith('webgl')&&this.hasAttribute('data-machine-canvas')) {
      const count=Number(sessionStorage.getItem('__portfolioAuditWebglContexts')||0)+1;
      sessionStorage.setItem('__portfolioAuditWebglContexts',String(count));
    }
    return nativeContext.call(this,type,...args);
  };
  addEventListener('pagehide',event=>sessionStorage.setItem('__portfolioAuditPageHidePersisted',String(event.persisted)));
  addEventListener('pageshow',event=>sessionStorage.setItem('__portfolioAuditPageShowPersisted',String(event.persisted)));
}

export function resumedImportArmed() {
  const startup=document.querySelector('[data-model-machine]')?.modelStartup;
  return Boolean(startup&&!startup.quiet&&portfolioStartupDeadlines.length>=2);
}

export function observeQuietMedia() {
  window.portfolioQuietMedia=['(prefers-reduced-motion:reduce)','(forced-colors:active)'].map(query=>{
    const list=matchMedia(query),events=[];
    list.addEventListener('change',event=>events.push({matches:event.matches,at:performance.now()}));
    return {query,list,events};
  });
}

export async function resumedImportObservation() {
  const root=document.querySelector('[data-model-machine]'),startup=root.modelStartup;
  window.resumedStartup=PortfolioModelStartup.start({retained:true});
  // Drain onStart's resolved controller await before observing boot's loading state.
  await new Promise(resolve=>queueMicrotask(resolve));
  return {freshAttempt:window.resumedStartup!==window.pendingStartup,render:root.dataset.render,
    deadlineCount:portfolioStartupDeadlines.length,startedAt:startup.startedAt,
    deadlineAt:startup.deadlineAt,observedAt:performance.now(),observedWallTime:Date.now()};
}
