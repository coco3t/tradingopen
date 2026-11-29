import { describe, expect, it, vi } from 'vitest';
import { StudyTemplateError, StudyTemplateService } from './study-template-service';

const indicator = { scriptId: 'a', title: 'A', version: 1, code: 'indicator("A")', overlay: true, visible: true, inputValues: {} };
function setup() {
  const data = new Map<string, string>();
  const adapter = {
    getAllStudyTemplates: vi.fn(async () => Array.from(data.keys(), name => ({ name }))),
    getStudyTemplateContent: vi.fn(async ({ name }: { name: string }) => { const value = data.get(name); if (value === undefined) throw new Error('missing'); return value; }),
    saveStudyTemplate: vi.fn(async ({ name, content }: { name: string; content: string }) => { data.set(name, content); }),
    removeStudyTemplate: vi.fn(async ({ name }: { name: string }) => { data.delete(name); }),
  };
  const operations = { capture: vi.fn(() => ({ chartId: 'one', indicators: [indicator] })), replace: vi.fn(() => true) };
  return { data, adapter, operations, service: new StudyTemplateService(adapter, operations) };
}
describe('study templates', () => {
  it('saves, lists, loads and deletes current-chart studies', async () => {
    const { service, operations } = setup();
    await service.save('  My studies  ');
    expect(await service.list()).toEqual(['  My studies  ']);
    await service.load('  My studies  ');
    expect(operations.replace).toHaveBeenCalledWith('one', [indicator]);
    await service.remove('  My studies  ');
    expect(await service.list()).toEqual([]);
  });
  it('requires explicit overwrite and rejects malformed or legacy content without changing studies', async () => {
    const { service, data, operations } = setup();
    await service.save('same');
    await expect(service.save('same')).rejects.toMatchObject({ code: 'duplicate' });
    await service.save('same', true);
    data.set('legacy', '{"studies":[]}');
    await expect(service.load('legacy')).rejects.toMatchObject({ code: 'unsupported' });
    data.set('broken', '{');
    await expect(service.load('broken')).rejects.toMatchObject({ code: 'invalid' });
    await expect(service.load('missing')).rejects.toThrow('missing');
    expect(operations.replace).not.toHaveBeenCalled();
  });
  it('surfaces replacement and storage failures', async () => {
    const { service, operations, adapter } = setup();
    await service.save('x');
    operations.replace.mockReturnValue(false);
    await expect(service.load('x')).rejects.toBeInstanceOf(StudyTemplateError);
    adapter.removeStudyTemplate.mockRejectedValueOnce(new Error('offline'));
    await expect(service.remove('x')).rejects.toThrow('offline');
  });
});
