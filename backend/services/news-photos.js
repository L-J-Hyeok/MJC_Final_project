'use strict';

function createNewsPhotos(getDb) {
  async function list() {
    const [photos] = await getDb().query(`
      SELECT photo.article_id, photo.article_source_url, photo.url,
        photo.alt, photo.caption, photo.credit, photo.source_url, photo.rights_url
      FROM public.editorial_news_photos AS photo
      LEFT JOIN public.editorial_posts AS post
        ON post.id = photo.post_id
        AND post.channel = 'news'
        AND post.active = true
        AND post.hidden = false
        AND post.deleted_at IS NULL
        AND post.source_url = photo.article_source_url
      WHERE photo.post_id IS NULL OR post.id IS NOT NULL
      ORDER BY photo.article_id
    `);
    return photos;
  }

  return { list };
}

module.exports = { createNewsPhotos };
