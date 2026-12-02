import { describe, expect, it } from 'vitest';
import { SITE_TEMPLATES, siteTemplate } from '../templates';

describe('site templates', () => {
  it('ships five distinct, small static sites', () => {
    expect(SITE_TEMPLATES).toHaveLength(5);
    expect(new Set(SITE_TEMPLATES.map((template) => template.id)).size).toBe(5);
    expect(new Set(SITE_TEMPLATES.map((template) => template.kind)).size).toBe(5);
    for (const template of SITE_TEMPLATES) {
      const files = Object.keys(template.files);
      expect(files).toContain('index.html');
      expect(files.some((file) => file.endsWith('.css'))).toBe(true);
      // Small: the whole template stays well under a typical bundle chunk.
      const size = Object.values(template.files).reduce((total, text) => total + text.length, 0);
      expect(size, template.id).toBeLessThan(24_000);
      expect(template.description.length).toBeGreaterThan(20);
    }
  });

  it('needs no network: no external scripts, styles, fonts or images', () => {
    for (const template of SITE_TEMPLATES) {
      const source = Object.values(template.files).join('\n');
      expect(source, template.id).not.toMatch(/<(script|link|img)[^>]+(src|href)="https?:/i);
      expect(source, template.id).not.toMatch(/@import\s+url\(/i);
      expect(source, template.id).not.toMatch(/url\(\s*['"]?https?:/i);
      expect(source).not.toContain('fonts.googleapis.com');
    }
  });

  it('is valid HTML with a single document root', () => {
    for (const template of SITE_TEMPLATES) {
      const html = template.files['index.html'];
      expect(html.startsWith('<!doctype html>'), template.id).toBe(true);
      expect(html.trimEnd().endsWith('</html>'), template.id).toBe(true);
      expect(html.match(/<body/g)?.length).toBe(1);
      expect(html).toContain('<title>');
      expect(html).toContain('name="viewport"');
    }
  });

  it('resolves by id and rejects an unknown id', () => {
    expect(siteTemplate('landing-aurora')?.name).toBe('Aurora landing page');
    expect(siteTemplate('nope')).toBeUndefined();
  });
});
