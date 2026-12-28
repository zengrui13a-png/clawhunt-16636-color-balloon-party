
// STARTER: scene skeleton only. Implement the core logic per ../requirements.md:
// seeded balloon/target colours, press scoring (+1 target / -1 wrong), timer,
// settlement ranking, restart, keyboard + touch zones, HUD sync.
// Also per ../requirements.md: 2-4 players, URL params (seed/duration/
// players/interval/...), 400ms grace/debounce, R on settlement only,
// M mute, modal focus management.
// Implement window.__GAME_STATE__() returning the full documented snapshot
// shape in ../requirements.md (the stub below is intentionally minimal).
(function(){"use strict";
// Register the stub FIRST: the engine-missing / WebGL-failure paths below
// return early, and a probe calling window.__GAME_STATE__() must still
// get the minimal snapshot instead of a TypeError on undefined.
window.__GAME_STATE__=function(){return Object.freeze({implemented:false,scores:Object.freeze([0,0,0,0]),playing:false,sequence:Object.freeze([])});};
const canvas=document.getElementById("game-canvas");
// Same engine-failure contract as reference/: visible above every
// overlay (z-index 999), never a silent blank page or uncaught error.
function showEngineError(message){
  let err=document.getElementById("engine-error");
  if(!err){err=document.createElement("div");err.id="engine-error";err.setAttribute("role","alert");
    err.style.cssText="position:fixed;inset:0;z-index:999;display:flex;align-items:center;justify-content:center;background:rgba(5,7,22,.92);color:#fff;font:700 18px system-ui;text-align:center;padding:24px";
    document.body.appendChild(err);}
  err.textContent=message;err.style.display="flex";
}
if(typeof pc==="undefined"){
  showEngineError("PlayCanvas engine failed to load (vendor/playcanvas.min.js). Check the file exists and reload.");
  return;
}
let app;
try{
  app=new pc.Application(canvas,{});
  canvas.addEventListener("webglcontextlost",(e)=>{e.preventDefault();
    showEngineError("Graphics context lost (WebGL). Wait for it to restore, or reload the page.");});
  canvas.addEventListener("webglcontextrestored",()=>{
    const err=document.getElementById("engine-error");if(err)err.style.display="none";});
  app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);app.setCanvasResolution(pc.RESOLUTION_AUTO);
  app.scene.ambientLight=new pc.Color(0.55,0.55,0.6);
  const cam=new pc.Entity("camera");cam.addComponent("camera",{clearColor:new pc.Color(0.08,0.1,0.18)});cam.setPosition(0,1.2,9);app.root.addChild(cam);
  // Narrow/portrait aspect: pull back so the balloon stays in frame.
  const fitCamera=()=>{const aspect=Math.max(0.3,window.innerWidth/Math.max(1,window.innerHeight));cam.setPosition(0,1.2,Math.max(9,6.28/aspect));};
  fitCamera();window.addEventListener("resize",fitCamera);
  const balloon=new pc.Entity("balloon");balloon.addComponent("render",{type:"sphere"});balloon.setLocalScale(1.5,1.9,1.5);app.root.addChild(balloon);
  app.start();
}catch(e){
  showEngineError("PlayCanvas/WebGL failed to start on this device or browser. Try a browser with WebGL enabled, then reload.");
  return;
}
// On success the stub registered at the top stays in place until the
// real implementation replaces it.
})();
