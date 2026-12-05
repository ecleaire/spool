const button=document.querySelector("#event-install");
const guide=document.querySelector("#event-install-guide");
const display=matchMedia("(display-mode: standalone)");
let pending=null;
function syncInstall(){
  button.hidden=display.matches || navigator.standalone===true;
  if(button.hidden)guide.hidden=true;
}
window.addEventListener("beforeinstallprompt",event=>{
  event.preventDefault();
  pending=event;
});
window.addEventListener("appinstalled",()=>{
  pending=null;
  guide.hidden=true;
  button.hidden=true;
});
display.addEventListener?.("change",syncInstall);
button.addEventListener("click",async()=>{
  const prompt=pending;
  if(!prompt){
    guide.hidden=!guide.hidden;
    button.setAttribute("aria-expanded",String(!guide.hidden));
    return;
  }
  pending=null;
  try{
    await prompt.prompt();
    await prompt.userChoice;
  }catch{
    guide.hidden=false;
    button.setAttribute("aria-expanded","true");
  }
});
syncInstall();
