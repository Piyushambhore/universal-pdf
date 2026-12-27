import {
  buildDocxBytes,
  buildPptxBytes,
  buildXlsxBytes,
} from '../document-engine/converters/ooxmlWriters';
import type {ParsedSheet} from '../document-engine/renderers/spreadsheetParser';
import type {ParsedSlide} from '../document-engine/renderers/presentationParser';
import type {WordBlock} from '../document-engine/renderers/wordParser';
import type {DocumentRecord} from '../types/document';
import {createNewDocumentFile} from './fileService';

export interface DocumentTemplate {
  id: string;
  title: string;
  subtitle: string;
  extension: 'docx' | 'xlsx' | 'pptx' | 'txt';
  mimeType: string;
  defaultBaseName: string;
}

export const DOCUMENT_TEMPLATES: DocumentTemplate[] = [
  {
    id: 'blank-docx',
    title: 'Blank Document',
    subtitle: 'Clean editable Word document (.docx)',
    extension: 'docx',
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    defaultBaseName: 'Untitled Document',
  },
  {
    id: 'meeting-notes',
    title: 'Meeting Notes',
    subtitle: 'Agenda, attendees, and action items table (.docx)',
    extension: 'docx',
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    defaultBaseName: 'Meeting Notes',
  },
  {
    id: 'project-proposal',
    title: 'Project Proposal',
    subtitle: 'Structured proposal with timeline and deliverables (.docx)',
    extension: 'docx',
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    defaultBaseName: 'Project Proposal',
  },
  {
    id: 'budget-tracker',
    title: 'Budget Tracker',
    subtitle: 'Spreadsheet with live SUM and variance formulas (.xlsx)',
    extension: 'xlsx',
    mimeType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    defaultBaseName: 'Budget Tracker',
  },
  {
    id: 'project-presentation',
    title: 'Project Presentation',
    subtitle: '4-slide editable deck ready to present (.pptx)',
    extension: 'pptx',
    mimeType:
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    defaultBaseName: 'Project Presentation',
  },
  {
    id: 'quick-note',
    title: 'Plain Text Note',
    subtitle: 'Lightweight offline UTF-8 text file (.txt)',
    extension: 'txt',
    mimeType: 'text/plain',
    defaultBaseName: 'Quick Note',
  },
];

function encodeUtf8(text: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text);
  }
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    bytes[i] = text.charCodeAt(i) & 0xff;
  }
  return bytes;
}

function buildTemplateBytes(templateId: string): Uint8Array {
  const today = new Date().toISOString().slice(0, 10);

  switch (templateId) {
    case 'blank-docx': {
      const blocks: WordBlock[] = [
        {type: 'heading', level: 1, text: 'Untitled Document'},
        {type: 'paragraph', text: 'Start writing here...'},
      ];
      return buildDocxBytes({blocks});
    }

    case 'meeting-notes': {
      const blocks: WordBlock[] = [
        {type: 'heading', level: 1, text: 'Meeting Notes'},
        {type: 'paragraph', text: `Date: ${today}  |  Location: —`},
        {type: 'heading', level: 2, text: 'Attendees'},
        {type: 'list_item', listMarker: '•', text: 'Participant 1'},
        {type: 'list_item', listMarker: '•', text: 'Participant 2'},
        {type: 'heading', level: 2, text: 'Agenda'},
        {type: 'list_item', listMarker: '1.', text: 'Review progress'},
        {type: 'list_item', listMarker: '2.', text: 'Discuss blockers'},
        {type: 'heading', level: 2, text: 'Action Items'},
        {
          type: 'table',
          rows: [
            ['Task', 'Owner', 'Due Date', 'Status'],
            ['Finalize draft', 'TBD', today, 'Open'],
            ['Share summary', 'TBD', today, 'Open'],
          ],
        },
      ];
      return buildDocxBytes({
        blocks,
        headerText: 'Meeting Notes',
        footerText: 'Created in unfold.',
      });
    }

    case 'project-proposal': {
      const blocks: WordBlock[] = [
        {type: 'heading', level: 1, text: 'Project Proposal'},
        {type: 'paragraph', text: `Prepared on ${today}`},
        {type: 'heading', level: 2, text: '1. Executive Summary'},
        {
          type: 'paragraph',
          text: 'Describe the core problem, objectives, and expected impact of this initiative.',
        },
        {type: 'heading', level: 2, text: '2. Scope & Deliverables'},
        {
          type: 'list_item',
          listMarker: '•',
          text: 'Phase 1: Discovery and requirements sign-off',
        },
        {
          type: 'list_item',
          listMarker: '•',
          text: 'Phase 2: Implementation and quality assurance',
        },
        {type: 'heading', level: 2, text: '3. Timeline'},
        {
          type: 'table',
          rows: [
            ['Milestone', 'Target Date', 'Owner'],
            ['Kickoff', today, 'Lead'],
            ['Review', today, 'Team'],
            ['Delivery', today, 'Lead'],
          ],
        },
      ];
      return buildDocxBytes({
        blocks,
        headerText: 'Project Proposal',
        footerText: 'Confidential Draft',
      });
    }

    case 'budget-tracker': {
      const sheets: ParsedSheet[] = [
        {
          name: 'Summary',
          colCount: 4,
          frozenRows: 1,
          frozenCols: 0,
          rows: [
            [
              {value: 'Category', colIndex: 0, rowIndex: 0},
              {value: 'Planned', colIndex: 1, rowIndex: 0},
              {value: 'Actual', colIndex: 2, rowIndex: 0},
              {value: 'Remaining', colIndex: 3, rowIndex: 0},
            ],
            [
              {value: 'Housing', colIndex: 0, rowIndex: 1},
              {value: '1200', colIndex: 1, rowIndex: 1},
              {value: '1200', colIndex: 2, rowIndex: 1},
              {value: '0', formula: 'B2-C2', colIndex: 3, rowIndex: 1},
            ],
            [
              {value: 'Groceries', colIndex: 0, rowIndex: 2},
              {value: '450', colIndex: 1, rowIndex: 2},
              {value: '380', colIndex: 2, rowIndex: 2},
              {value: '70', formula: 'B3-C3', colIndex: 3, rowIndex: 2},
            ],
            [
              {value: 'Utilities', colIndex: 0, rowIndex: 3},
              {value: '180', colIndex: 1, rowIndex: 3},
              {value: '165', colIndex: 2, rowIndex: 3},
              {value: '15', formula: 'B4-C4', colIndex: 3, rowIndex: 3},
            ],
            [
              {value: 'Transport', colIndex: 0, rowIndex: 4},
              {value: '150', colIndex: 1, rowIndex: 4},
              {value: '110', colIndex: 2, rowIndex: 4},
              {value: '40', formula: 'B5-C5', colIndex: 3, rowIndex: 4},
            ],
            [
              {value: 'Total', colIndex: 0, rowIndex: 5},
              {value: '1980', formula: 'SUM(B2:B5)', colIndex: 1, rowIndex: 5},
              {value: '1855', formula: 'SUM(C2:C5)', colIndex: 2, rowIndex: 5},
              {value: '125', formula: 'SUM(D2:D5)', colIndex: 3, rowIndex: 5},
            ],
          ],
        },
        {
          name: 'Log',
          colCount: 3,
          frozenRows: 1,
          frozenCols: 0,
          rows: [
            [
              {value: 'Date', colIndex: 0, rowIndex: 0},
              {value: 'Item', colIndex: 1, rowIndex: 0},
              {value: 'Amount', colIndex: 2, rowIndex: 0},
            ],
            [
              {value: today, colIndex: 0, rowIndex: 1},
              {value: 'Sample Entry', colIndex: 1, rowIndex: 1},
              {value: '0', colIndex: 2, rowIndex: 1},
            ],
          ],
        },
      ];
      return buildXlsxBytes(sheets);
    }

    case 'project-presentation': {
      const slides: ParsedSlide[] = [
        {
          slideNumber: 1,
          title: 'Project Overview',
          textBlocks: [`Presented on ${today}`, 'Prepared with unfold.'],
          tables: [],
          imageDataUris: [],
          elements: [],
          aspectRatio: 16 / 9,
          notes: 'Introduce the project goals and audience.',
        },
        {
          slideNumber: 2,
          title: 'Problem & Opportunity',
          textBlocks: [
            'Key challenge being solved',
            'Target users and measurable impact',
          ],
          tables: [],
          imageDataUris: [],
          elements: [],
          aspectRatio: 16 / 9,
          notes: 'Explain why this initiative matters now.',
        },
        {
          slideNumber: 3,
          title: 'Execution Plan',
          textBlocks: [
            'Milestone 1: Research & Prototype',
            'Milestone 2: Build & Verify',
            'Milestone 3: Release & Review',
          ],
          tables: [],
          imageDataUris: [],
          elements: [],
          aspectRatio: 16 / 9,
          notes: 'Walk through timeline and dependencies.',
        },
        {
          slideNumber: 4,
          title: 'Next Steps',
          textBlocks: ['Confirm owners', 'Schedule check-in', 'Open Q&A'],
          tables: [],
          imageDataUris: [],
          elements: [],
          aspectRatio: 16 / 9,
          notes: 'Close with concrete action items.',
        },
      ];
      return buildPptxBytes(slides);
    }

    case 'quick-note':
    default: {
      return encodeUtf8(`# Quick Note (${today})\n\nStart typing here...\n`);
    }
  }
}

export async function createDocumentFromTemplate(
  templateId: string,
  customBaseName?: string,
): Promise<DocumentRecord> {
  const tpl =
    DOCUMENT_TEMPLATES.find(t => t.id === templateId) ?? DOCUMENT_TEMPLATES[0];
  const rawBase = (customBaseName ?? '').trim() || tpl.defaultBaseName;
  const cleanBase = rawBase.replace(/[\\/:*?"<>|]/g, '_');
  const suffix = cleanBase.toLowerCase().endsWith(`.${tpl.extension}`)
    ? ''
    : `.${tpl.extension}`;
  const fileName = `${cleanBase}${suffix}`;
  const bytes = buildTemplateBytes(tpl.id);
  return createNewDocumentFile(fileName, bytes, tpl.mimeType);
}
