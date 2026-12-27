import type {NavigatorScreenParams} from '@react-navigation/native';

export type MainTabParamList = {
  Home: undefined;
  Files: undefined;
  Tools: undefined;
  Settings: undefined;
};

export type ToolRunnerId =
  | 'pdf_merge'
  | 'pdf_split'
  | 'pdf_compress'
  | 'pdf_pages'
  | 'pdf_page_numbers'
  | 'pdf_crop'
  | 'pdf_sign'
  | 'pdf_redact'
  | 'pdf_repair'
  | 'pdf_forms'
  | 'pdf_flatten'
  | 'pdf_remove_annots'
  | 'pdf_overlay'
  | 'image_to_pdf'
  | 'pdf_to_images'
  | 'text_to_pdf'
  | 'office_to_pdf'
  | 'pdf_watermark'
  | 'pdf_protect'
  | 'pdf_unlock'
  | 'extract_text'
  | 'archive_extract'
  | 'create_zip'
  | 'convert_document'
  | 'batch_convert'
  | 'image_crop_scan'
  | 'ocr_recognize';

export type RootStackParamList = {
  MainTabs: NavigatorScreenParams<MainTabParamList>;
  Reader: {
    documentId: string;
  };
  Vault: undefined;
  FormatRegistry: undefined;
  ToolRunner: {
    toolId: ToolRunnerId;
  };
};
