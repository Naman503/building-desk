import { describe, expect, it } from 'vitest';
import { setupTestApp } from './helpers';

const ctx = setupTestApp();

describe('API documentation', () => {
  it('builds the OpenAPI document with every route in it', async () => {
    const res = await ctx.app.request('/openapi.json');
    expect(res.status).toBe(200);
    const doc = await res.json();
    expect(doc.openapi).toBe('3.1.0');
    expect(Object.keys(doc.paths)).toEqual(
      expect.arrayContaining([
        '/v1/auth/login',
        '/v1/requests',
        '/v1/requests/{id}',
        '/v1/requests/{id}/attachments',
        '/v1/requests/{id}/attachments/{attachmentId}',
        '/v1/events',
      ]),
    );
    const upload = doc.paths['/v1/requests/{id}/attachments'].post.requestBody;
    expect(upload.content['multipart/form-data'].schema.properties.file).toMatchObject({
      type: 'string',
      format: 'binary',
    });
  });
});
