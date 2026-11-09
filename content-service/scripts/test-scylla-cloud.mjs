/**
 * Smoke-test Scylla Cloud using the same options shape as ScyllaVideoStore.
 * Usage (PowerShell):
 *   $env:SCYLLA_USERNAME='scylla'
 *   $env:SCYLLA_PASSWORD='...'
 *   node scripts/test-scylla-cloud.mjs
 */
import { Client, types } from 'cassandra-driver';
import { randomUUID } from 'node:crypto';

const contactPoints = (
  process.env.SCYLLA_CONTACT_POINTS ||
  'node-0.aws-us-east-1.563153a1d58ccd226120.clusters.scylla.cloud,node-1.aws-us-east-1.563153a1d58ccd226120.clusters.scylla.cloud,node-2.aws-us-east-1.563153a1d58ccd226120.clusters.scylla.cloud'
)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const localDataCenter = process.env.SCYLLA_DATACENTER || 'AWS_US_EAST_1';
const keyspace = process.env.SCYLLA_KEYSPACE || 'metr';
const username = process.env.SCYLLA_USERNAME?.trim();
const password = process.env.SCYLLA_PASSWORD?.trim();

if (!username || !password) {
  console.error('Set SCYLLA_USERNAME and SCYLLA_PASSWORD');
  process.exit(1);
}

const client = new Client({
  contactPoints,
  localDataCenter,
  credentials: { username, password },
  protocolOptions: { port: Number(process.env.SCYLLA_PORT || 9042) },
  keyspace,
  socketOptions: { connectTimeout: 20000 },
});

const videoId = randomUUID();
const cityId = randomUUID();
const advertiserId = randomUUID();
const publishedAt = new Date();

await client.connect();
console.log('connected');

await client.execute(
  `INSERT INTO videos_by_id (
    video_id, post_id, city_id, city_name_en, city_name_ar, district,
    property_type, title, price, thumbnail_url, advertiser_id,
    advertiser_username, status, published_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  [
    types.Uuid.fromString(videoId),
    types.Uuid.fromString(videoId),
    types.Uuid.fromString(cityId),
    'Riyadh',
    'الرياض',
    'Al-Worood',
    'villa',
    'Cloud smoke test listing',
    900000,
    '/uploads/test.jpg',
    types.Uuid.fromString(advertiserId),
    'cloud_tester',
    'PUBLISHED',
    publishedAt,
  ],
  { prepare: true },
);

await client.execute(
  `INSERT INTO videos_by_city (city_id, published_at, video_id, property_type)
   VALUES (?, ?, ?, ?)`,
  [
    types.Uuid.fromString(cityId),
    publishedAt,
    types.Uuid.fromString(videoId),
    'villa',
  ],
  { prepare: true },
);

const byId = await client.execute(
  `SELECT title, city_name_en, status FROM videos_by_id WHERE video_id = ?`,
  [types.Uuid.fromString(videoId)],
  { prepare: true },
);
const byCity = await client.execute(
  `SELECT video_id FROM videos_by_city WHERE city_id = ?`,
  [types.Uuid.fromString(cityId)],
  { prepare: true },
);

console.log('read by id:', byId.first());
console.log('read by city count:', byCity.rowLength);

await client.execute(`DELETE FROM videos_by_id WHERE video_id = ?`, [
  types.Uuid.fromString(videoId),
]);
await client.execute(
  `DELETE FROM videos_by_city WHERE city_id = ? AND published_at = ? AND video_id = ?`,
  [
    types.Uuid.fromString(cityId),
    publishedAt,
    types.Uuid.fromString(videoId),
  ],
);

await client.shutdown();
console.log('SMOKE TEST OK');
