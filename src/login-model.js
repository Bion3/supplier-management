import {taskPages} from './workspace-model.js';
const destinations=new Set([...taskPages,'/index.html','/workspace.html']);
export function loginDestination(value,origin){
 try{
  const url=new URL(value||'/hub.html',origin);
  if(url.origin!==origin||!destinations.has(url.pathname))return '/hub.html';
  // The root is the general entrypoint. An explicit supplier link still opens the supplier task.
  return (url.pathname==='/'?'/hub.html':url.pathname)+url.search+url.hash;
 }catch{return '/hub.html';}
}
export function loginError(error){const message=String(error?.message||'');if(/invalid login credentials/i.test(message))return '邮箱或密码不正确。';if(/rate|too many|频繁/i.test(message))return '请求过于频繁，请稍后重试。';if(/权限|失效|暂不可用/.test(message))return message;return '登录失败，请检查账号信息和网络后重试。';}
