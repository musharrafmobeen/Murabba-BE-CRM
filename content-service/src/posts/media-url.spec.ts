import { thumbnailUrlFor } from './media-url.js';

describe('thumbnailUrlFor', () => {
  const media = [
    { id: 'm1', path: 'posts/p/media/a.jpg' },
    { id: 'm2', path: 'posts/p/media/b.jpg' },
  ];

  it('uses the cover when present', () => {
    expect(thumbnailUrlFor('m2', media)).toBe('/uploads/posts/p/media/b.jpg');
  });

  it('falls back to the first media item', () => {
    expect(thumbnailUrlFor(null, media)).toBe('/uploads/posts/p/media/a.jpg');
    expect(thumbnailUrlFor('missing', media)).toBe(
      '/uploads/posts/p/media/a.jpg',
    );
  });

  it('returns null without media', () => {
    expect(thumbnailUrlFor('m1', [])).toBeNull();
  });
});
