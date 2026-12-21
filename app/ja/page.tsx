import JaLanding from '@/components/ja/JaLanding';
import JsonLd from '@/components/ja/JsonLd';
import {
  breadcrumbNode,
  jaPageMetadata,
  organizationNode,
  serviceNode,
} from '@/lib/seo/site';

const PATH = '/ja';
const TITLE = '中小企業のAI導入・業務自動化・Web制作｜Neural Point Analytica';
const DESCRIPTION =
  '東京のNeural Point Analytica。中小企業向けに、AIエージェントの導入、問い合わせ・請求・社内ナレッジなどの業務自動化、受託開発、Webサイト制作を行います。';

export const metadata = jaPageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: PATH,
  enPath: '/',
  keywords: [
    '中小企業',
    'AIエージェント',
    '業務自動化',
    '受託開発',
    'Web制作',
    'DX',
    'Neural Point Analytica',
  ],
});

export default function JaOverviewPage() {
  return (
    <>
      <JsonLd
        graph={[
          organizationNode(),
          serviceNode({
            name: '中小企業向けAI導入・業務自動化・受託開発・Web制作',
            serviceType: 'ソフトウェア開発',
            path: PATH,
            description: DESCRIPTION,
          }),
          breadcrumbNode([
            { name: 'Neural Point Analytica', path: '/' },
            { name: 'サービス', path: PATH },
          ]),
        ]}
      />
      <JaLanding
        artId="ja-overview"
        shape="blueprint"
        label="サービス"
        title="中小企業の開発"
        lead="東京の開発チームです。中小企業のAIエージェント導入、業務自動化、受託開発、Web制作を行います。"
        sections={[
          {
            label: 'サービス',
            title: '主な領域',
            rows: [
              {
                title: 'AIエージェント',
                body: '問い合わせ、請求、社内文書、営業調査。',
                href: '/ja/ai-agent',
              },
              {
                title: 'Webサイト・DX',
                body: 'サイトから、社内の台帳と案件管理まで。',
                href: '/ja/dx-web',
              },
              {
                title: '受託開発',
                body: 'Webアプリケーション、業務システム、データ基盤。',
                href: '/contact',
              },
            ],
          },
          {
            label: '開発工程',
            title: '進め方',
            rows: [
              { title: '現状を確認する' },
              { title: '初期版の範囲を決める' },
              { title: '実装して納品する', body: 'ソースコードは納品します。' },
            ],
          },
        ]}
        cta={{
          label: 'お問い合わせ',
          body: '仕様書は不要です。',
          link: '開発のご相談',
        }}
      />
    </>
  );
}
