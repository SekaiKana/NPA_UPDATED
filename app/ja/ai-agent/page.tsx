import JaLanding from '@/components/ja/JaLanding';
import JsonLd from '@/components/ja/JsonLd';
import {
  breadcrumbNode,
  faqNode,
  jaPageMetadata,
  organizationNode,
  serviceNode,
} from '@/lib/seo/site';

const PATH = '/ja/ai-agent';
const TITLE = '中小企業のAIエージェント導入・業務自動化｜Neural Point Analytica';
const DESCRIPTION =
  '問い合わせ対応、請求・バックオフィス、社内ナレッジの検索（RAG）、営業リサーチ。中小企業の手順に合わせたAIエージェントを、東京のNeural Point Analyticaが設計・開発します。';

const FAQS = [
  {
    q: 'AIエージェントとは、何を指しますか？',
    a: '決まった手順を実行するソフトウェアです。分類、検索、転記、調査の整理を行います。',
  },
  {
    q: '社内の文書は、モデルの学習に使いますか？',
    a: '検索して参照する構成（RAG）が基本です。',
  },
  {
    q: '仕様書がなくても相談できますか？',
    a: '不要です。今の手順を書いてください。',
  },
  {
    q: 'ソースコードは納品されますか？',
    a: '納品します。',
  },
  {
    q: 'どのくらいの期間ですか？',
    a: '範囲を絞った初期版はおおむね2週間です。',
  },
  {
    q: '今使っている会計ソフトや表計算とつなぎますか？',
    a: 'つなぎます。API、ファイル、データベースに対応します。',
  },
] as const;

export const metadata = jaPageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: PATH,
  keywords: [
    '中小企業',
    'AIエージェント導入',
    '業務自動化',
    '問い合わせ対応',
    '請求',
    'バックオフィス',
    '社内ナレッジ',
    'RAG',
    '営業リサーチ',
  ],
});

export default function AiAgentPage() {
  return (
    <>
      <JsonLd
        graph={[
          organizationNode(),
          serviceNode({
            name: '中小企業向けAIエージェント導入・業務自動化',
            serviceType: 'AIエージェント導入',
            path: PATH,
            description: DESCRIPTION,
          }),
          faqNode(FAQS),
          breadcrumbNode([
            { name: 'Neural Point Analytica', path: '/' },
            { name: 'サービス', path: '/ja' },
            { name: 'AIエージェント導入', path: PATH },
          ]),
        ]}
      />
      <JaLanding
        artId="ja-ai-agent"
        shape="network"
        label="業務自動化"
        title="AIエージェント"
        lead="問い合わせ、請求、社内ナレッジ、営業調査。繰り返す手順をソフトウェアにします。"
        sections={[
          {
            label: '対象',
            title: '自動化する業務',
            rows: [
              { title: '問い合わせ対応', body: '分類と、資料からの回答。' },
              { title: '請求・バックオフィス', body: '作成、転記、更新。' },
              { title: '社内ナレッジ', body: '規程や提案を検索します。' },
              { title: '営業リサーチ', body: '公開情報を集め、要約します。' },
            ],
          },
          {
            label: '開発工程',
            title: '開発の進め方',
            rows: [
              { title: '現状の業務' },
              { title: '初期版の範囲' },
              { title: '実装', body: '範囲を絞った初期版はおおむね2週間です。' },
              { title: '納品', body: 'ソースコード一式を渡します。' },
            ],
          },
          {
            id: 'faq',
            label: '質問',
            title: 'よくある質問',
            rows: FAQS.map((faq) => ({ title: faq.q, body: faq.a })),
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
