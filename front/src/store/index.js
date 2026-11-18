import { createStore } from 'vuex'
import { request } from '../api/client'
export default createStore({
 state:{user:null,authError:null,isAdmin:false},
 mutations:{
  user(s,user){s.user=user},
  admin(s,val){s.isAdmin=Boolean(val)},
  error(s,e){s.authError=e},
 },
 actions:{
  async checkAdmin({state,commit}){
   if(!state.user){commit('admin',false);return false}
   try{await request('/api/admin/session');commit('admin',true);return true}
   catch(_e){commit('admin',false);return false}
  },
  async restore({commit,dispatch}){
   try{const r=await request('/api/auth/me');commit('user',r.data);commit('error',null);await dispatch('checkAdmin');return true}
   catch(e){commit('user',null);commit('admin',false);commit('error',e.status===401?null:e.code);return false}
  },
  async login({commit,dispatch},body){
   const r=await request('/api/auth/login',{method:'POST',body});
   commit('user',r.data.user);
   commit('error',null);
   await dispatch('checkAdmin');
  },
  async logout({commit}){
   try{await request('/api/auth/logout',{method:'POST',body:{}})}
   catch(e){if(e.status!==401)throw e}
   commit('user',null);
   commit('admin',false);
   commit('error',null);
  }
 }
})
