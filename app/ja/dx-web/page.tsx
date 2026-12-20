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
    a: 'できます。後から業務システムやAIの処理を足す場合に備え、問い合わせの項目と、受け取ったあとに社内で行う作業を先に確認します。',
  },
  {
    q: '今の文章や写真は使えますか？',
    a: '使えるものは引き継ぎます。足りない説明は、業務の内容を確認してから書きます。',
  },
  {
    q: 'スマートフォンと検索には対応しますか？',
    a: '画面は、スマートフォンでの閲覧と操作を前提にします。ページの本文は、検索エンジンが読めるHTMLとしてサーバーから返します。検索順位そのものは保証しません。',
  },
  {
    q: '仕様書は必要ですか？',
    a: '不要です。今のサイト、受けたい問い合わせ、その後に社内で行う作業を教えてください。',
  },
  {
    q: 'ソースコードは納品されますか？',
    a: '納品します。受け取った側で改修することも、他の開発会社に引き継ぐこともできます。',
  },
  {
    q: '期間の目安はありますか？',
    a: '範囲を絞った初期版はおおむね2週間です。ページ数や、社内システムとの接続が多い場合は、開始時に工期の目安を伝えます。',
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
        lead="Webサイトは、仕事の依頼を受け取る入口です。見た目を整えることと合わせて、送られた内容が社内のシステムに入り、必要な箇所だけAIの処理につながる流れを設計します。サイトの刷新を、業務のデジタル化（DX）の最初の範囲として扱います。"
        sections={[
          {
            label: '構成',
            title: '先に決めること',
            rows: [
              {
                title: '誰に何を伝えるか',
                body: '事業の内容、頼めること、頼む前に知りたいことを、ページごとに分けます。',
              },
              {
                title: '送ったあとの流れ',
                body: '問い合わせ、予約、資料請求のどれを受けるかと、送った人に次に何が起きるかを決めます。',
              },
              {
                title: 'スマートフォン',
                body: '画面は、スマートフォンでの閲覧と操作を前提に組みます。',
              },
              {
                title: '読める本文',
                body: 'ページの本文は、サーバーがHTMLとして返します。スクリプトの実行後にだけ現れる文章にはしません。',
              },
            ],
          },
          {
            label: '連携',
            title: 'サイトの先',
            rows: [
              {
                title: '台帳や案件管理',
                body: '届いた内容をメールの受信箱だけに残さず、顧客台帳や案件管理に入る経路を作ります。',
              },
              {
                title: '転記を減らす',
                body: 'サイトの項目と社内システムの項目の対応を決め、同じ内容を二度入れる箇所を減らします。',
              },
              {
                title: 'AIの処理',
                body: (
                  <span>
                    分類と回答の下書きまでをソフトウェアが行い、送信は担当者が判断します。範囲は<TransitionLink href="/ja/ai-agent" className={`link-u ${styles.inlineLink}`}>AIエージェントのページ</TransitionLink>に書いています。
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
          body: '仕様書は不要です。今のサイトと、受けたい問い合わせが分かれば十分です。',
          link: '開発のご相談',
        }}
      />
    </>
  );
}
