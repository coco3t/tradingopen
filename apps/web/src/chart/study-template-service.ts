import type { PineWorkspaceSnapshot } from '../stores/pineStore';
import type { SaveLoadAdapter } from './save-load-adapter';

export type TemplateIndicators = PineWorkspaceSnapshot['indicatorsByChart'][string];
export interface StudyTemplateOperations {
  capture(): { chartId: string; indicators: TemplateIndicators };
  /** Validate and replace only this chart's studies; return false if it cannot be done. */
  replace(chartId: string, indicators: unknown): boolean;
}

type TemplateAdapter = Pick<SaveLoadAdapter, 'getAllStudyTemplates' | 'getStudyTemplateContent' | 'saveStudyTemplate' | 'removeStudyTemplate'>;
interface StudyTemplateContent { kind: 'pine-study-template'; version: 1; indicators: TemplateIndicators }

export class StudyTemplateError extends Error {
  constructor(public code: 'nameRequired' | 'duplicate' | 'invalid' | 'unsupported' | 'replaceFailed') { super(code); }
}

export class StudyTemplateService {
  constructor(private adapter: TemplateAdapter, private operations: StudyTemplateOperations) {}

  async list(): Promise<string[]> {
    return (await this.adapter.getAllStudyTemplates()).map(item => item.name);
  }

  async save(name: string, overwrite = false): Promise<void> {
    if (!name.trim()) throw new StudyTemplateError('nameRequired');
    const snapshot = this.operations.capture();
    const content: StudyTemplateContent = { kind: 'pine-study-template', version: 1, indicators: snapshot.indicators };
    // Serialize before awaiting, so subsequent chart edits do not change this save.
    const serialized = JSON.stringify(content);
    if (!overwrite && (await this.list()).includes(name)) throw new StudyTemplateError('duplicate');
    await this.adapter.saveStudyTemplate({ name, content: serialized });
  }

  async load(name: string): Promise<void> {
    const chartId = this.operations.capture().chartId;
    const raw = await this.adapter.getStudyTemplateContent({ name });
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { throw new StudyTemplateError('invalid'); }
    if (!parsed || typeof parsed !== 'object' || (parsed as StudyTemplateContent).kind !== 'pine-study-template' ||
        (parsed as StudyTemplateContent).version !== 1 || !Array.isArray((parsed as StudyTemplateContent).indicators)) {
      throw new StudyTemplateError('unsupported');
    }
    if (!this.operations.replace(chartId, (parsed as StudyTemplateContent).indicators)) {
      throw new StudyTemplateError('replaceFailed');
    }
  }

  async remove(name: string): Promise<void> {
    await this.adapter.removeStudyTemplate({ name });
  }
}
