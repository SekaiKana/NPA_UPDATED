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
    a: '合意した範囲の手順を実行するソフトウェアです。問い合わせの分類、文書の検索、転記、調査結果の整理などを行います。',
  },
  {
    q: '社内の文書は、モデルの学習に使いますか？',
    a: 'いいえ、学習には使用しません。社内文書を検索して参照する構成（RAG）を基本とし、回答には出典を付けます。',
  },
  {
    q: '仕様書がなくても相談できますか？',
    a: 'できます。現在の手順、滞っている箇所、守る必要がある条件を書いてください。詳細な仕様書は不要です。',
  },
  {
    q: 'ソースコードは納品されますか？',
    a: '納品します。納品後は自社での改修や、他の開発会社への引き継ぎも自由に行えます。',
  },
  {
    q: 'どのくらいの期間ですか？',
    a: '範囲を絞った初期版はおおむね2週間です。対象が広い場合は、開始時に工期の目安を伝えます。',
  },
  {
    q: '今使っている会計ソフトや表計算とつなぎますか？',
    a: 'API、ファイル、データベースのほか、APIのない情報源からの取り込みも設計の対象です。失敗した処理を、安全にやり直せる経路にしておきます。',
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
        lead="繰り返しの手順をソフトウェアにします。問い合わせの分類、文書の検索、転記、調査の整理を、決まった流れで行います。"
        sections={[
          {
            label: '対象',
            title: '自動化する業務',
            rows: [
              {
                title: '問い合わせ対応',
                body: '届いた問い合わせを種類で分け、社内の資料から回答の下書きを作り、担当者に渡します。',
              },
              {
                title: '請求・バックオフィス',
                body: '請求データの作成、転記、状態の更新など、表計算と手作業で回している処理を業務システムに移します。',
              },
              {
                title: '社内ナレッジ',
                body: '規程、マニュアル、過去の提案などの文書を検索し、出典つきで答えます。',
              },
              {
                title: '営業リサーチ',
                body: '公開情報の収集、一覧化、社内の項目に沿った要約を、同じ手順で繰り返せるようにします。',
              },
            ],
          },
          {
            label: '開発工程',
            title: '開発の進め方',
            rows: [
              {
                title: '現状の業務',
                body: '現在の業務手順や担当者、ボトルネック、手作業での転記箇所を確認します。その内容が要件の出発点です。',
              },
              {
                title: '初期版の範囲',
                body: '実装の前に、システム構成と初期版に含める処理を合意します。対象外もこの段階で決めます。',
              },
              {
                title: '実装',
                body: '短い周期で作り、動いているものを確認しながら進めます。誤ってはいけない処理は、リリースの前に確認します。範囲を絞った初期版はおおむね2週間です。',
              },
              {
                title: '納品',
                body: '稼働するシステムとソースコード一式を渡します。自社での改修や、他の開発会社への引き継ぎができます。',
              },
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
          body: '仕様書は不要です。自動化したい手順と、今困っている箇所が分かれば十分です。',
          link: '開発のご相談',
        }}
      />
    </>
  );
}
