/**
 * Exercises ScyllaVideoStore the same way the Nest app does.
 */
import { ConfigService } from '@nestjs/config';
import { ScyllaVideoStore } from '../dist/search/scylla-video-store.js';
import { randomUUID } from 'node:crypto';

const env = {
  SCYLLA_CONTACT_POINTS:
    process.env.SCYLLA_CONTACT_POINTS ||
    'node-0.aws-us-east-1.563153a1d58ccd226120.clusters.scylla.cloud,node-1.aws-us-east-1.563153a1d58ccd226120.clusters.scylla.cloud,node-2.aws-us-east-1.563153a1d58ccd226120.clusters.scylla.cloud',
  SCYLLA_DATACENTER: process.env.SCYLLA_DATACENTER || 'AWS_US_EAST_1',
  SCYLLA_KEYSPACE: process.env.SCYLLA_KEYSPACE || 'metr',
  SCYLLA_USERNAME: process.env.SCYLLA_USERNAME || '',
  SCYLLA_PASSWORD: process.env.SCYLLA_PASSWORD || '',
  SCYLLA_PORT: process.env.SCYLLA_PORT || '9042',
  SCYLLA_SSL: process.env.SCYLLA_SSL || 'false',
  SCYLLA_REPLICATION_FACTOR: process.env.SCYLLA_REPLICATION_FACTOR || '3',
};

if (!env.SCYLLA_USERNAME || !env.SCYLLA_PASSWORD) {
  console.error('Set SCYLLA_USERNAME and SCYLLA_PASSWORD');
  process.exit(1);
}

const config = {
  get: (key, defaultValue) =>
    env[key] !== undefined && env[key] !== '' ? env[key] : defaultValue,
} ;

const store = new ScyllaVideoStore(config);
await store.onModuleInit();

if (!store.enabled()) {
  console.error('ScyllaVideoStore did not connect');
  process.exit(1);
}
console.log('ScyllaVideoStore enabled');

const videoId = randomUUID();
const cityId = randomUUID();
const doc = {
  videoId,
  postId: videoId,
  cityId,
  cityNameEn: 'Jeddah',
  cityNameAr: 'جدة',
  district: 'Corniche',
  propertyType: 'apartment',
  title: 'Nest store cloud test',
  price: 750000,
  thumbnailUrl: '/uploads/nest-test.jpg',
  advertiserId: randomUUID(),
  advertiserUsername: 'nest_tester',
  status: 'PUBLISHED',
  publishedAt: new Date().toISOString(),
};

await store.upsert(doc);
const byIds = await store.getByIds([videoId]);
const byCity = await store.listByCity(cityId, {
  propertyType: 'apartment',
  limit: 10,
  offset: 0,
});

console.log('getByIds:', byIds.map((d) => ({ title: d.title, city: d.cityNameEn })));
console.log('listByCity total:', byCity.total, 'title:', byCity.items[0]?.title);

await store.remove(videoId);
const after = await store.getByIds([videoId]);
console.log('after delete:', after.length);

await store.onModuleDestroy();
console.log('NEST STORE TEST OK');
