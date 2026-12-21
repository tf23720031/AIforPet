'use strict'
window.walkIdentity=new Promise(resolve=>{
 const sdk=document.createElement('script')
 sdk.src='https://static.line-scdn.net/liff/edge/2/sdk.js'
 sdk.onload=async()=>{
  try{
   await window.liff.init({liffId:'2013321591-5JaSlUGA'})
   if(!liff.isInClient())return resolve({})
   resolve({idToken:liff.getIDToken()||''})
  }catch{fallback()}
 }
 function fallback(){
  document.querySelector('header small').textContent='運動手帳 · 網頁模式'
  resolve(/Line\//i.test(navigator.userAgent)?{idToken:''}:{})
 }
 sdk.onerror=fallback
 document.head.appendChild(sdk)
})
