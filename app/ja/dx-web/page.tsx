import JaLanding from '@/components/ja/JaLanding';
import JsonLd from '@/components/ja/JsonLd';
import { TransitionLink } from '@/components/motion/PageTransition';
import {
  breadcrumbNode,
  faqNode,
  jaPageMetadata,
  organizationNode,
  serviceNode,
} from '@/lib/seo/site';
import styles from '../ja.module.css';

const PATH = '/ja/dx-web';
const TITLE = '中小企業のWebサイト刷新・業務システム連携｜Neural Point Analytica';
const DESCRIPTION =
  '中小企業のWebサイトを、問い合わせの受け皿で終わらせず、社内の業務システムとAIの処理につながる形で作ります。東京のNeural Point Analyticaが設計・開発します。';

const FAQS = [
  {
    q: 'サイト制作だけでも依頼できますか？',
    a: 'できます。',
  },
  {
    q: '今の文章や写真は使えますか？',
    a: '使えるものは引き継ぎます。',
  },
  {
    q: 'スマートフォンと検索には対応しますか？',
    a: 'スマートフォンでの操作が前提です。本文はHTMLで返します。',
  },
  {
    q: '仕様書は必要ですか？',
    a: '不要です。',
  },
  {
    q: 'ソースコードは納品されますか？',
    a: '納品します。',
  },
  {
    q: '期間の目安はありますか？',
    a: '範囲を絞った初期版はおおむね2週間です。',
  },
] as const;

export const metadata = jaPageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: PATH,
  keywords: [
    '中小企業',
    'Webサイト制作',
    'サイトリニューアル',
    'ホームページ刷新',
    'DX',
    '業務システム連携',
    '問い合わせ',
  ],
});

export default function DxWebPage() {
  return (
    <>
      <JsonLd
        graph={[
          organizationNode(),
          serviceNode({
            name: '中小企業向けWebサイト刷新・業務システム連携',
            serviceType: 'Webサイト制作',
            path: PATH,
            description: DESCRIPTION,
          }),
          faqNode(FAQS),
          breadcrumbNode([
            { name: 'Neural Point Analytica', path: '/' },
            { name: 'サービス', path: '/ja' },
            { name: 'Webサイトの刷新', path: PATH },
          ]),
        ]}
      />
      <JaLanding
        artId="ja-dx-web"
        shape="planes"
        label="Web・DX"
        title="サイトの刷新"
        lead="Webサイトを、社内システムとAIにつながる入口にします。"
        sections={[
          {
            label: '構成',
            title: '先に決めること',
            rows: [
              { title: '誰に何を伝えるか', body: '事業と、頼めること。' },
              { title: '送ったあとの流れ', body: '問い合わせ、予約、資料請求。' },
              { title: 'スマートフォン' },
              { title: '読める本文', body: '本文はHTMLで返します。' },
            ],
          },
          {
            label: '連携',
            title: 'サイトの先',
            rows: [
              { title: '台帳や案件管理', body: '受信箱で終わらせません。' },
              { title: '転記を減らす' },
              {
                title: 'AIの処理',
                body: (
                  <span>
                    詳細は<TransitionLink href="/ja/ai-agent" className={`link-u ${styles.inlineLink}`}>AIエージェントのページ</TransitionLink>。
                  </span>
                ),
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
          body: '仕様書は不要です。',
          link: '開発のご相談',
        }}
      />
    </>
  );
}
