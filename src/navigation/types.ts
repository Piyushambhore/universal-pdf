import type {NavigatorScreenParams} from '@react-navigation/native';

export type MainTabParamList = {
  Home: undefined;
  Files: undefined;
  Tools: undefined;
  Settings: undefined;
};

export type RootStackParamList = {
  MainTabs: NavigatorScreenParams<MainTabParamList>;
  Reader: {
    documentId: string;
  };
  Vault: undefined;
  FormatRegistry: undefined;
  ToolRunner: {
    toolId:
      | 'pdf_merge'
      | 'pdf_split'
      | 'pdf_compress'
      | 'pdf_pages'
      | 'image_to_pdf'
      | 'pdf_to_images'
      | 'text_to_pdf'
      | 'pdf_watermark'
      | 'pdf_protect'
      | 'pdf_unlock'
      | 'extract_text'
      | 'archive_extract'
      | 'create_zip'
      | 'convert_document'
      | 'image_crop_scan'
      | 'ocr_recognize';
  };
};
