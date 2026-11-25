"use strict";
const express = require("express");
const wrap = require("../http/async-handler");
const { requireAdmin } = require("../auth/admin");
const limiterFactory = require("../auth/limiter");
const opsMetrics = require("../services/ops-metrics");
module.exports = function createCommunity({
  store = require("../services/editorial-postgres").createStore(),
  admin = requireAdmin(),
  details = require("../services/community-details").createDetails(),
  photos = require('../services/community-photos').createPhotos(),
  viewLimitMax = 20,
  viewLimitWindowMs = 60 * 1000,
} = {}) {
  const r = express.Router();
  const viewLimiter = limiterFactory();
  const user = wrap(async (req, _res, next) => {
    const uid = req.session?.user_id;
    if (!uid) {
      throw Object.assign(new Error("AUTH_REQUIRED"), {
        code: "AUTH_REQUIRED",
        status: 401,
      });
    }
    try {
      const usersModel = require("../db/connection").getDatabase()?.models?.users;
      if (typeof usersModel?.findByPk === "function") {
        const found = await usersModel.findByPk(uid, { attributes: ["id"] });
        if (!found) {
          if (typeof req.session?.destroy === "function") req.session.destroy(() => {});
          throw Object.assign(new Error("AUTH_REQUIRED"), {
            code: "AUTH_REQUIRED",
            status: 401,
          });
        }
      }
    } catch (err) {
      if (err?.code === "AUTH_REQUIRED") throw err;
    }
    next();
  });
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
      const rateKey = q.session?.user_id
        ? "view-user:" + q.session.user_id
        : "view-anon:" + (q.ip || q.sessionID || "unknown");
      if (!viewLimiter.take(rateKey, viewLimitMax, viewLimitWindowMs)) {
        throw Object.assign(new Error("RATE_LIMITED"), {
          code: "RATE_LIMITED",
          status: 429,
        });
      }
      const identity = q.session?.user_id
        ? "user:" + q.session.user_id
        : q.ip
          ? "anon-ip:" + q.ip
          : "session:" + q.sessionID;
      return details.view(q.params.id, identity);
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
  const audit = (q, action, target) => {
    opsMetrics.recordAdminAudit({
      requestId: q.requestId || null,
      actorId: q.adminUser?.id ?? q.session?.user_id ?? null,
      action,
      target
    });
  };
  r.put(
    "/admin/community/:id/moderation",
    admin,
    send(async (q) => {
      const out = await store.moderate("post", q.params.id, q.params.id, q.body);
      audit(q, "community.post.moderate", `post:${q.params.id}`);
      return out;
    })
  );
  r.delete(
    "/admin/community/:id/purge",
    admin,
    send(async (q) => {
      const out = await store.moderate("post", q.params.id, q.params.id, {}, true);
      audit(q, "community.post.purge", `post:${q.params.id}`);
      return out;
    })
  );
  r.put(
    "/admin/community/:id/comments/:comment/moderation",
    admin,
    send(async (q) => {
      const out = await store.moderate("comment", q.params.id, q.params.comment, q.body);
      audit(q, "community.comment.moderate", `post:${q.params.id}:comment:${q.params.comment}`);
      return out;
    })
  );
  r.delete(
    "/admin/community/:id/comments/:comment/purge",
    admin,
    send(async (q) => {
      const out = await store.moderate("comment", q.params.id, q.params.comment, {}, true);
      audit(q, "community.comment.purge", `post:${q.params.id}:comment:${q.params.comment}`);
      return out;
    })
  );
  return r;
};
