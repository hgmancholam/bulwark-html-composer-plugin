import { expect, test } from 'vitest';
import { hasSignature, signatureBlock } from '../src/lib/signature.js';

test('an HTML signature keeps its code, and its images become files', () => {
  const { block, files } = signatureBlock({ htmlSignature: '<p>Alice &ntilde;</p><img alt="a" src="data:image/jpeg;base64,/9j/"><img src="https://example.com/x.png">', textSignature: 'Alice' }, () => 'id@x');
  expect(block).toBe('<div style="margin:0 0 16px"><p>Alice &ntilde;</p><img alt="a" src="cid:id@x"><img src="https://example.com/x.png"></div>');
  expect(files).toMatchObject([{ filename: 'signature-1.jpg', mimeType: 'image/jpeg', contentId: 'id@x', embedded: true }]);
  expect([...new Uint8Array(files[0].content)]).toEqual([255, 216, 255]);
});

test('a text signature is escaped', () => {
  expect(signatureBlock({ htmlSignature: ' ', textSignature: 'Alice <a@example.org>\r\nSales\n' }).block).toBe('<div style="margin:0 0 16px">Alice &lt;a@example.org&gt;<br>\nSales</div>');
});

test('code that would break the design is refused, and an empty signature is none', () => {
  expect(signatureBlock({ htmlSignature: '</div><b>Alice' })).toBeNull();
  expect([undefined, {}, { htmlSignature: ' ', textSignature: '' }].some(hasSignature)).toBe(false);
});
