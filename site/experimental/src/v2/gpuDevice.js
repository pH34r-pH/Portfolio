// The macro view and room own separate lifetimes. Never keep a failed
// device alive, or report a deliberate release as a loss of hardware.
export async function gpuView(create,failed) {
  const adapter=await navigator.gpu?.requestAdapter({powerPreference:'high-performance'});
  if(!adapter || adapter.info?.isFallbackAdapter) return null;
  const device=await adapter.requestDevice();
  try {
    const format=navigator.gpu.getPreferredCanvasFormat();
    device.pushErrorScope('validation');
    const present=await create(device,format);
    const error=await device.popErrorScope();
    if(error) throw error;
    const view=present();
    device.lost.then(info=>{if(info.reason!=='destroyed') failed(info);});
    device.addEventListener('uncapturederror',e=>failed(e.error));
    return view;
  } catch(error) {
    device.destroy();
    throw error;
  }
}
