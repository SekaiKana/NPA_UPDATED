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
        title={<>中小企業向け<br />AI・システム開発</>}
        lead="Neural Point Analytica（NPA）は、東京のソフトウェア開発チームです。中小企業の業務に合わせて、AIエージェントの導入、業務の自動化、受託開発、Webサイトの制作を行います。画面と裏側の処理を、同時に設計します。"
        sections={[
          {
            label: 'サービス',
            title: '主な領域',
            rows: [
              {
                title: 'AIエージェント',
                body: '問い合わせの分類、請求や転記、社内文書の検索、営業のための調査など、繰り返している手順をソフトウェアにします。',
                href: '/ja/ai-agent',
              },
              {
                title: 'Webサイト・DX',
                body: 'サイトを入口にして、送られた内容が社内の台帳や案件管理につながるところまで設計します。',
                href: '/ja/dx-web',
              },
              {
                title: '受託開発',
                body: 'Webアプリケーション、業務システム、データ基盤の設計と実装です。範囲を絞った初期版はおおむね2週間です。ソースコードは納品します。',
                href: '/contact',
              },
            ],
          },
          {
            label: '開発工程',
            title: '進め方',
            rows: [
              {
                title: '現状を確認する',
                body: '今の手順、担当、滞っている箇所、手作業でデータを渡している箇所を確認します。',
              },
              {
                title: '初期版の範囲を決める',
                body: '含める処理と含めない処理を、実装の前に合意します。',
              },
              {
                title: '実装して納品する',
                body: '稼働するシステムとソースコード一式を渡します。自社での改修や、他の開発会社への引き継ぎができます。',
              },
            ],
          },
        ]}
        cta={{
          label: 'お問い合わせ',
          body: '仕様書は不要です。業務の概要と、今困っている箇所が分かれば十分です。',
          link: '開発のご相談',
        }}
      />
    </>
  );
}
