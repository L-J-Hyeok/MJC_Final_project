"use strict";
const express = require("express");
const wrap = require("../http/async-handler");
const { requireAdmin } = require("../auth/admin");
module.exports = function createCommunity({
  store = require("../services/editorial-postgres").createStore(),
  admin = requireAdmin(),
  details = require("../services/community-details").createDetails(),
  photos = require('../services/community-photos').createPhotos(),
} = {}) {
  const r = express.Router();
  const user = (req, _res, next) =>
    req.session?.user_id
      ? next()
      : next(
          Object.assign(new Error("AUTH_REQUIRED"), {
            code: "AUTH_REQUIRED",
            status: 401,
          })
        );
  const send = (fn) =>
    wrap(async (req, res) => res.json({ data: await fn(req) }));
  r.get(
    "/editorial/community-features",
    send(async () => ({ enabled: await details.ready(), photos: await photos.capabilities() }))
  );
  const limiter = require('../auth/limiter')();
  r.put('/editorial/community-photos/:key', user, (req,_res,next)=>{
    if (!limiter.take('photo:'+req.session.user_id,12,60000)) return next(Object.assign(new Error('PHOTO_LIMIT'),{code:'PHOTO_LIMIT',status:429}));
    next();
  }, require('body-parser').raw({type:'application/octet-stream',limit:'10mb',inflate:false}), send(req=>photos.upload(String(req.session.user_id),req.params.key,req.body,req.query.post_id)));
  r.get('/editorial/community-photos/:id',wrap(async(req,res)=>{
    const buffer=await photos.file(req.params.id,req.session?.user_id ? String(req.session.user_id) : null);
    res.set({'Cache-Control':'private, no-store, max-age=0','Vary':'Cookie','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Content-Disposition':'inline; filename="community-photo.webp"'}).type('image/webp').send(buffer);
  }));
  r.get('/admin/community-photos/:id',admin,wrap(async(req,res)=>{
    const buffer=await photos.adminFile(req.params.id,req.adminUser);
    res.set({'Cache-Control':'private, no-store, max-age=0','Vary':'Cookie','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Content-Disposition':'inline; filename="community-photo.webp"'}).type('image/webp').send(buffer);
  }));
  r.delete('/editorial/community-photos/:id',user,send(req=>photos.abandon(req.params.id,String(req.session.user_id))));
  r.post(
    "/editorial/community/:id/view",
    send((q) => {
      require("../services/editorial-policy").fields(q.body || {}, []);
      if (
        /prefetch|prerender/i.test(
          (q.get("Purpose") || "") + " " + (q.get("Sec-Purpose") || "")
        )
      )
        throw Object.assign(new Error("INVALID_INPUT"), {
          code: "INVALID_INPUT",
          status: 422,
        });
      return details.view(
        q.params.id,
        q.session?.user_id
          ? "user:" + q.session.user_id
          : "session:" + q.sessionID
      );
    })
  );
  r.put(
    "/editorial/community/:id/recommendation",
    user,
    send((q) =>
      details.recommend(q.params.id, String(q.session.user_id), q.body)
    )
  );
  r.post(
    "/editorial/community",
    user,
    send((q) => store.userPost(String(q.session.user_id), q.body))
  );
  r.put(
    "/editorial/community/:id",
    user,
    send((q) => store.userPost(String(q.session.user_id), q.body, q.params.id))
  );
  r.delete(
    "/editorial/community/:id",
    user,
    send((q) =>
      store.userPost(String(q.session.user_id), q.body || {}, q.params.id, true)
    )
  );
  r.get(
    "/editorial/community/:id/comments",
    send((q) => store.comments(q.params.id,false,q.session?.user_id))
  );
  r.post(
    "/editorial/community/:id/comments",
    user,
    send((q) => store.comment(String(q.session.user_id), q.params.id, q.body))
  );
  r.put(
    "/editorial/community/:id/comments/:comment",
    user,
    send((q) =>
      store.comment(
        String(q.session.user_id),
        q.params.id,
        q.body,
        q.params.comment
      )
    )
  );
  r.delete(
    "/editorial/community/:id/comments/:comment",
    user,
    send((q) =>
      store.comment(
        String(q.session.user_id),
        q.params.id,
        q.body || {},
        q.params.comment,
        true
      )
    )
  );
  r.get(
    "/admin/community/:id/comments",
    admin,
    send((q) => store.comments(q.params.id, true))
  );
  r.get('/admin/community/:id',admin,send(async q=>{
    const row=await store.detail('community',q.params.id,{admin:true});
    return (await details.decorate([row],String(q.session.user_id)))[0];
  }));
  r.put(
    "/admin/community/:id/moderation",
    admin,
    send((q) => store.moderate("post", q.params.id, q.params.id, q.body))
  );
  r.delete(
    "/admin/community/:id/purge",
    admin,
    send((q) => store.moderate("post", q.params.id, q.params.id, {}, true))
  );
  r.put(
    "/admin/community/:id/comments/:comment/moderation",
    admin,
    send((q) =>
      store.moderate("comment", q.params.id, q.params.comment, q.body)
    )
  );
  r.delete(
    "/admin/community/:id/comments/:comment/purge",
    admin,
    send((q) =>
      store.moderate("comment", q.params.id, q.params.comment, {}, true)
    )
  );
  return r;
};
