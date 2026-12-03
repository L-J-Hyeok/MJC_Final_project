import { createStore } from 'vuex'
import { request } from '../api/client'
let inflightRestore = null
export default createStore({
 state:{user:null,authError:null,isAdmin:false,sessionChecked:false,adminChecked:false},
 mutations:{
  user(s,user){s.user=user},
  admin(s,val){s.isAdmin=Boolean(val)},
  error(s,e){s.authError=e},
  sessionChecked(s,val){s.sessionChecked=Boolean(val)},
  adminChecked(s,val){s.adminChecked=Boolean(val)},
 },
 actions:{
  async checkAdmin({state,commit},opts={}){
   if(!state.user){commit('admin',false);commit('adminChecked',false);return false}
   if(!opts.force&&state.adminChecked)return state.isAdmin
   try{await request('/api/admin/session');commit('admin',true);commit('adminChecked',true);return true}
   catch(_e){commit('admin',false);commit('adminChecked',true);return false}
  },
  async restore({state,commit,dispatch},opts={}){
   if(!opts.force&&state.sessionChecked)return Boolean(state.user)
   if(!opts.force&&inflightRestore)return inflightRestore
   const run=(async()=>{
    try{const r=await request('/api/auth/me');commit('user',r.data);commit('error',null);commit('sessionChecked',true);await dispatch('checkAdmin');return true}
    catch(e){
     const isUnauthorized=e&&e.status===401
     commit('user',null);commit('admin',false);commit('adminChecked',false);
     commit('sessionChecked',isUnauthorized);
     commit('error',isUnauthorized?null:e.code);
     return false
    }
    finally{if(inflightRestore===run)inflightRestore=null}
   })()
   inflightRestore=run
   return run
  },
  async login({commit,dispatch},body){
   const r=await request('/api/auth/login',{method:'POST',body});
   commit('user',r.data.user);
   commit('error',null);
   commit('sessionChecked',true);
   commit('adminChecked',false);
   await dispatch('checkAdmin',{force:true});
  },
  async logout({commit}){
   try{await request('/api/auth/logout',{method:'POST',body:{}})}
   catch(e){if(e.status!==401)throw e}
   commit('user',null);
   commit('admin',false);
   commit('adminChecked',false);
   commit('sessionChecked',true);
   commit('error',null);
  }
 }
})
