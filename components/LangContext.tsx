'use client';

import { usePathname } from 'next/navigation';
import {
  createContext,
  useContext,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useIsomorphicLayoutEffect } from '@/hooks/useIsomorphicLayoutEffect';
import {
  getLang,
  getServerLang,
  setLang as writeLang,
  subscribeLang,
  type Lang,
} from '@/lib/lang/store';

interface LangContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: string) => string;
}

/**
 * Site copy, English and Japanese.
 *
 * Written as technical editorial copy: accuracy, specificity, readability.
 * No slogans, no manufactured personality, no adjectives used to create an
 * impression. Japanese is written independently, not as a gloss of English.
 *
 * Operating facts the studio already states: clients receive the source code;
 * a tightly scoped first version often takes about two weeks. Do not invent
 * clients, results, cadences, reply SLAs or capabilities. Hero lines stay
 * short enough to clear the hero art.
 *
 * Biographies keep supplied facts only. Each person should read their own
 * before publication.
 */
const translations: Record<string, Record<Lang, string>> = {
  // ---- Navigation -------------------------------------------------------
  'nav.work': { EN: 'Work', JP: '開発事例' },
  'nav.capabilities': { EN: 'Capabilities', JP: '開発領域' },
  'nav.studio': { EN: 'Studio', JP: '私たちについて' },
  'nav.contact': { EN: 'Contact', JP: 'お問い合わせ' },
  'nav.cta': { EN: 'Discuss a project', JP: '開発のご相談' },
  'nav.menu': { EN: 'Menu', JP: 'メニュー' },
  'nav.close': { EN: 'Close', JP: '閉じる' },
  'nav.primary': { EN: 'Primary', JP: 'メイン' },
  'nav.language': { EN: 'Language', JP: '言語' },

  // ---- Home: hero -------------------------------------------------------
  /* Three lines; the third is accent-coloured. Japanese runs to two, so its
     middle line is empty and the page skips it. */
  'home.hero.l1': { EN: 'Custom', JP: 'ソフトウェアとAIの' },
  'home.hero.l2': { EN: 'software', JP: '' },
  'home.hero.l3': { EN: 'development.', JP: '設計・開発' },
  'home.hero.sub': {
    EN: 'Neural Point Analytica develops custom software in Tokyo: web applications, internal systems, AI applications, data pipelines and interactive websites.',
    JP: '東京を拠点とする独立系ソフトウェア開発チームです。業務システム、Webアプリケーション、AIシステム、データ基盤の開発を手掛けています。',
  },

  // ---- Home: statement --------------------------------------------------
  'home.statement.label': { EN: 'Approach', JP: '開発方針' },
  'home.statement.body': {
    EN: 'We build the software your business is missing.',
    JP: '事業に必要なシステムを、設計から実装まで',
  },

  // ---- Home: capabilities index ----------------------------------------
  'home.cap.label': { EN: 'Capabilities', JP: '開発領域' },
  'home.cap.title': { EN: 'Development areas', JP: '主な領域' },
  'home.cap.link': { EN: 'All areas', JP: '一覧' },

  // ---- Home: work -------------------------------------------------------
  'home.work.label': { EN: 'Work', JP: '開発事例' },
  'home.work.title': { EN: 'Selected work', JP: '開発事例' },
  'home.work.link': { EN: 'All work', JP: '一覧' },

  // ---- Home: how we work ------------------------------------------------
  'home.approach.label': { EN: 'Approach', JP: '開発方針' },
  'home.approach.title': { EN: 'Review before tool selection', JP: '技術選定の前に現状を確認' },
  'home.approach.body': {
    EN: 'Current workflows and systems are reviewed first. Required functions, security, maintenance and the cost of later changes are assessed before tools are selected.',
    JP: '既存の業務フローとシステム構成を確認し、必要な機能、セキュリティ、運用・保守、将来の改修コストを検討したうえで技術を選定します。',
  },
  /* Reading order is 3, 1. Ownership, then first version. Two weeks is
     typical for a tight scope, not a universal promise. */
  'home.spec1.value': { EN: '2', JP: '2' },
  'home.spec1.unit': { EN: 'weeks', JP: '週間' },
  'home.spec1.label': { EN: 'Typical first version', JP: '初期版の目安' },
  'home.spec3.value': { EN: '100', JP: '100' },
  'home.spec3.unit': { EN: 'percent', JP: '％' },
  'home.spec3.label': { EN: 'Source code ownership', JP: 'ソースコードの帰属' },

  // ---- Home: the reel ---------------------------------------------------
  /* Captions for the six drawings. Keep them descriptive of the process. */
  'reel.label': { EN: 'Process', JP: '開発工程' },
  'reel.title': { EN: 'Development process', JP: '開発工程' },
  'reel.hud.shot': { EN: 'Shot', JP: 'ショット' },
  'reel.nav': { EN: 'Process steps', JP: '工程' },
  'reel.goto': { EN: 'Go to step', JP: '工程へ移動' },

  'reel.s1.name': { EN: 'Requirements', JP: '要件' },
  'reel.s1.title': { EN: 'Review current *operations.*', JP: '現状の*業務*を確認' },
  'reel.s1.sub': {
    EN: 'Identify where work queues, fails, or depends on manual data transfer.',
    JP: '業務の滞り、失敗、手作業でのデータ受け渡しがある箇所を確認します。',
  },
  'reel.s2.name': { EN: 'Design', JP: '設計' },
  'reel.s2.title': { EN: 'Define the *architecture.*', JP: '*システム構成*を定義' },
  'reel.s2.sub': {
    EN: 'Data, processing, services, models and interfaces are decided before tools are chosen.',
    JP: 'データ、処理、サービス、モデル、画面を、技術選定の前に決めます。',
  },
  'reel.s3.name': { EN: 'Build', JP: '実装' },
  'reel.s3.title': { EN: '*Implement* the design.', JP: '設計に沿って*実装*' },
  'reel.s3.sub': {
    EN: 'Applications, internal systems, retrieval pipelines and interfaces within the agreed scope.',
    JP: '合意した範囲の業務システム、Webアプリケーション、検索基盤、画面などを実装します。',
  },
  'reel.s4.name': { EN: 'Deploy', JP: '導入' },
  'reel.s4.title': { EN: '*Deploy* a first version.', JP: '*初期版*をリリース' },
  'reel.s4.sub': {
    EN: 'A tightly scoped first version often takes about two weeks.',
    JP: '範囲を絞った初期版はおおむね2週間です。',
  },
  'reel.s5.name': { EN: 'Verify', JP: '確認' },
  'reel.s5.title': { EN: '*Verify* against requirements.', JP: '要件を*確認*' },
  'reel.s5.sub': {
    EN: 'Check that the operational problems identified at the start have been addressed.',
    JP: '着手時に確認した業務上の問題が解消されているかを確認します。',
  },
  'reel.s6.name': { EN: 'Handover', JP: '納品' },
  'reel.s6.title': { EN: '*Source code* handover.', JP: '*ソースコード*の納品' },
  'reel.s6.sub': {
    EN: 'Clients receive the source code and may keep, modify or transfer it.',
    JP: 'ソースコード一式を納品します。自社での改修や他社への引き継ぎが可能です。',
  },

  /* Annotations drawn inside the reel canvas. Keep them short. */
  'reel.c.queue': { EN: 'Queue', JP: '待ち' },
  'reel.c.throughput': { EN: 'Throughput', JP: '処理量' },
  'reel.c.bottleneck': { EN: 'Bottleneck', JP: '滞り' },
  'reel.c.l1': { EN: 'Data', JP: 'データ' },
  'reel.c.l2': { EN: 'Pipelines', JP: 'パイプライン' },
  'reel.c.l3': { EN: 'Services', JP: 'サービス' },
  'reel.c.l4': { EN: 'Models', JP: 'モデル' },
  'reel.c.l5': { EN: 'Interfaces', JP: '画面' },
  'reel.c.week': { EN: 'Week', JP: '週' },
  'reel.c.weekOf': { EN: 'Week {n}', JP: '第{n}週' },
  'reel.c.deploy': { EN: 'Deploy', JP: 'デプロイ' },
  'reel.c.mvp': { EN: 'V1', JP: '初期版' },

  // ---- Home / global CTA ------------------------------------------------
  'cta.label': { EN: 'Contact', JP: 'お問い合わせ' },
  'cta.title': { EN: 'Discuss a project', JP: '開発のご相談' },
  'cta.body': {
    EN: 'A short description is enough. A full specification is not required.',
    JP: '仕様書は不要です。概要のみで構いません。',
  },
  'cta.button': { EN: 'Discuss a project', JP: '開発のご相談' },

  // ---- Work -------------------------------------------------------------
  'work.label': { EN: 'Work', JP: '開発事例' },
  'work.title': { EN: 'Selected work', JP: '開発事例' },
  'work.desc': {
    EN: 'Descriptions of completed projects, published when the facts are confirmed.',
    JP: '完了した案件の説明です。事実が確認できたものから掲載します。',
  },
  'work.placeholder.note': {
    EN: 'In preparation',
    JP: '準備中',
  },
  'work.index': { EN: 'Index', JP: '一覧' },
  'work.sector': { EN: 'Sector', JP: '業種' },
  'work.year': { EN: 'Year', JP: '年' },
  'work.scope': { EN: 'Scope', JP: '担当範囲' },

  // ---- Capabilities -------------------------------------------------------
  'cap.label': { EN: 'Capabilities', JP: '開発領域' },
  'cap.title': { EN: 'Development areas', JP: '開発領域' },
  'cap.desc': {
    EN: 'Projects often cover more than one of the areas below. If it is unclear which apply, describe the work and we will advise.',
    JP: '案件は下の複数領域にまたがることがあります。該当が不明な場合は、業務内容をお知らせください。',
  },
  'cap.1.title': { EN: 'Web applications', JP: 'Webアプリケーション' },
  'cap.1.desc': {
    EN: 'Multi-tenant products, client portals, and account or booking systems. Data models, access controls and everyday user flows are designed with the interface.',
    JP: 'マルチテナントのSaaS、顧客向けポータル、会員・予約システムなど。データモデル、アクセス制御、日常操作の導線は画面と合わせて設計します。',
  },
  'cap.2.title': { EN: 'AI systems', JP: 'AIシステム' },
  'cap.2.desc': {
    EN: 'Document search with retrieval-augmented generation (RAG), search over internal knowledge, and automation of manual steps. Design covers what the model may access, how answers cite sources, and when the system should not answer.',
    JP: '社内文書の検索拡張生成（RAG）、社内ナレッジの検索、手作業工程の自動化など。モデルが参照してよい情報、回答の出典、回答しない条件を設計時に定めます。',
  },
  'cap.3.title': { EN: 'Internal systems', JP: '業務システム' },
  'cap.3.desc': {
    EN: 'Operational software that replaces spreadsheets and informal processes: administration screens, case management and related workflows, including exception handling.',
    JP: '表計算や非公式な運用を置き換える業務ソフトウェア。管理画面、案件管理、例外処理を含む業務フローなど。',
  },
  'cap.4.title': { EN: 'Data engineering', JP: 'データ基盤' },
  'cap.4.desc': {
    EN: 'Ingestion, transformation and delivery across APIs, files, databases and sources without APIs. Paths are designed so failed runs can be retried safely.',
    JP: 'API、ファイル、データベース、APIのない情報源からの取り込み・変換・配送。失敗時に安全に再実行できる経路を設計します。',
  },
  'cap.5.title': { EN: 'Analysis and reporting', JP: '分析・レポート' },
  'cap.5.desc': {
    EN: 'Statistical analysis, scheduled reports and dashboards on data the organization already holds. Metric definitions, sources and refresh intervals are part of the deliverable.',
    JP: '保有データを対象とした統計分析、定期レポート、ダッシュボード。指標の定義、データ出所、更新頻度も成果物に含めます。',
  },
  'cap.7.title': { EN: 'Interactive 3D', JP: 'インタラクティブ3D' },
  'cap.7.desc': {
    EN: 'Real-time 3D, physics and motion in the browser, including on phones. This website is one example. 3D is used where it serves the page; otherwise a simpler interface is preferred.',
    JP: 'ブラウザ上のリアルタイム3D、物理演算、モーション。スマートフォンでも動作する前提です。本サイトもその一例です。ページの役割に必要な場合に限り使用します。',
  },

  'cap.6.title': { EN: 'Prototypes', JP: 'プロトタイプ' },
  'cap.6.desc': {
    EN: 'A first version that users can operate before a larger scope is fixed. Built so it can still be changed. When the scope is narrow, this often takes about two weeks.',
    JP: '本開発の前に、利用者が操作できる初期版が必要な場合に開発します。後から変更できる構成にします。範囲が狭い場合、おおむね2週間です。',
  },

  // ---- Studio -----------------------------------------------------------
  'studio.label': { EN: 'Studio', JP: '私たちについて' },
  'studio.title': { EN: 'About', JP: '会社概要' },
  'studio.desc': {
    EN: 'Neural Point Analytica is an independent software development company in Tokyo. Clients work directly with the engineers who design and implement the software, and with the people who define project requirements.',
    JP: 'Neural Point Analytica（NPA）は、東京のソフトウェア開発会社です。設計・実装を担当するエンジニアと、要件を整理する担当者が直接対応します。',
  },

  'studio.principles.label': { EN: 'Working practices', JP: '開発体制' },
  'studio.p1.title': { EN: 'Same team through delivery', JP: '担当の継続' },
  'studio.p1.desc': {
    EN: 'The people who agree the approach remain responsible for implementation.',
    JP: '方針を合意した担当者が、実装まで責任を持ちます。',
  },
  'studio.p2.title': { EN: 'Interface and system together', JP: '画面とシステムの同時設計' },
  'studio.p2.desc': {
    EN: 'Screens and interaction are designed while the underlying system is still being defined.',
    JP: '画面と操作は、裏側のシステム構成を検討する段階から並行して設計します。',
  },
  'studio.p3.title': { EN: 'Scope control', JP: '開発範囲の整理' },
  'studio.p3.desc': {
    EN: 'Scope is reduced when a smaller system is easier to operate and maintain.',
    JP: '運用・改修しやすい規模のほうが妥当な場合は、開発範囲を絞ります。',
  },

  'studio.commitment.label': { EN: 'Process', JP: '開発工程' },
  'studio.commitment.title': { EN: 'Project stages', JP: '案件の進め方' },
  'studio.c1.label': { EN: 'Current operations', JP: '現状確認' },
  'studio.c1.body': {
    EN: 'Review how work is done today, who does it, and where it stalls, fails or depends on manual data transfer. That review forms the requirements.',
    JP: '現在の業務の進め方、担当者、滞りや手作業でのデータ受け渡しを確認します。その内容が要件定義の出発点になります。',
  },
  'studio.c2.label': { EN: 'Architecture', JP: 'システム設計' },
  'studio.c2.body': {
    EN: 'Agree the system structure and the scope of a first version before implementation: conditions that must hold, dependencies, and items out of scope.',
    JP: '実装の前に、システム構成と初期版の範囲を合意します。維持すべき条件、依存関係、対象外の範囲もこの段階で決めます。',
  },
  'studio.c3.label': { EN: 'Implementation', JP: '実装・リリース' },
  'studio.c3.body': {
    EN: 'Built in short cycles so the software can be reviewed while it is still changing. Behavior that must not fail is tested before each release. A tightly scoped first version often takes about two weeks. Larger projects take longer; an estimate is given at the start.',
    JP: '短い周期で実装し、変更を確認しながら進めます。誤動作が許されない挙動はリリース前に確認します。範囲を絞った初期版はおおむね2週間です。規模が大きい案件は、開始時に工期の目安を伝えます。',
  },
  'studio.c4.label': { EN: 'Deliverables', JP: '納品物' },
  'studio.c4.body': {
    EN: 'A working system and its source code. Clients may keep, modify or transfer the code.',
    JP: '稼働するシステムとソースコード一式を納品します。自社での改修や他社への引き継ぎが可能です。',
  },

  'studio.linkedin': { EN: 'LinkedIn', JP: 'LinkedIn' },

  'studio.team.label': { EN: 'Team', JP: 'チーム' },
  'studio.team.title': { EN: 'Team', JP: 'チーム' },
  'studio.m1.title': { EN: 'Co-CEO / Lead Engineer', JP: '共同代表 / リードエンジニア' },
  /* Facts: AI/ML and new products; quantitative financial modelling;
     Neuberger Berman; founded an AI startup; Applied Research Engineering
     at Sakana AI alongside NPA. */
  'studio.m1.bio': {
    EN: 'Leads engineering. Focuses on AI and machine learning systems and on taking new products from concept into use. Background in quantitative financial modelling. Applied AI to finance at Neuberger Berman and founded an AI startup. Also works in Applied Research Engineering at Sakana AI.',
    JP: 'エンジニアリングを統括。AI・機械学習システムの開発と新規プロダクトの立ち上げを担当。計量ファイナンスを背景に、Neuberger Bermanで金融分野へのAI適用に従事し、AIスタートアップを創業。NPAと並行してSakana AIでApplied Research Engineeringも担当。',
  },
  'studio.m2.title': { EN: 'Technical Lead', JP: 'テクニカルリード' },
  /* Facts: application development end to end; mathematics at Waterloo;
     AI Engineer at AISTGroup on ML and computer vision. */
  'studio.m2.bio': {
    EN: 'Leads application development from back-end services to the interface. Studied mathematics at the University of Waterloo. Worked as an AI engineer at AISTGroup on machine learning and computer vision.',
    JP: 'アプリケーション開発をバックエンドから画面まで担当。ウォータールー大学で数学を専攻。AISTGroupでAIエンジニアとして機械学習とコンピュータビジョンに従事。',
  },
  'studio.m3.title': { EN: 'Co-CEO / Product Strategist', JP: '共同代表 / プロダクト戦略' },
  'studio.m3.bio': {
    EN: 'Defines project goals, required approvals and build priority. Background in strategy consulting and data analytics.',
    JP: '案件の達成目標、合意が必要な関係者、開発の優先順位を整理。戦略コンサルティングとデータ分析の経験。',
  },
  'studio.m4.title': { EN: 'Chief Client Officer', JP: 'クライアント責任者' },
  'studio.m4.bio': {
    EN: 'Usually takes the first conversation. Turns requests into requirements the team can implement, and stays involved until the agreed scope is delivered.',
    JP: '初回のやり取りを担当することが多い。依頼内容を実装可能な要件に整理し、合意範囲の納品まで関与。',
  },

  // ---- Contact ----------------------------------------------------------
  'contact.label': { EN: 'Contact', JP: 'お問い合わせ' },
  'contact.title': { EN: 'Contact', JP: 'お問い合わせ' },
  'contact.desc': {
    EN: 'A full specification is not required. Describe the work, where it is stuck, and any constraints that affect the approach.',
    JP: '仕様書は不要です。業務内容、滞っている箇所、提案前に共有が必要な制約を書いてください。',
  },
  'contact.direct': { EN: 'Email', JP: 'メール' },
  'contact.f.name': { EN: 'Name', JP: 'お名前' },
  'contact.f.email': { EN: 'Email', JP: 'メールアドレス' },
  'contact.f.company': { EN: 'Company', JP: '会社名' },
  'contact.f.message': { EN: 'Project details', JP: '相談内容' },
  'contact.f.submit': { EN: 'Send', JP: '送信する' },
  'contact.f.sending': { EN: 'Sending', JP: '送信中' },
  'contact.f.sent': {
    EN: 'Received. Thank you.',
    JP: '受け付けました。',
  },
  'contact.f.error': {
    EN: 'The message could not be sent. Please email instead.',
    JP: '送信に失敗しました。メールで連絡してください。',
  },
  'contact.f.required': { EN: 'Required', JP: '必須' },

  // ---- Work: held back ---------------------------------------------------
  'work.soon.label': { EN: 'Work', JP: '開発事例' },
  'work.soon.title': { EN: 'In preparation', JP: '準備中' },
  'work.soon.desc': {
    EN: 'Project descriptions are being prepared. Contact us for information about completed work.',
    JP: '開発事例を準備しています。完了した案件についてはお問い合わせください。',
  },
  'work.soon.cta': { EN: 'Ask about completed work', JP: '開発事例について問い合わせる' },

  // ---- Not found / error ------------------------------------------------
  'nf.label': { EN: 'Error 404', JP: 'エラー 404' },
  'nf.title': { EN: 'Page not found', JP: 'ページが見つかりません' },
  'nf.desc': {
    EN: 'The address is incorrect, or the page has moved. Current pages are listed below.',
    JP: 'URLが異なるか、ページが移動しています。現在のページは以下です。',
  },
  'nf.home': { EN: 'Back to homepage', JP: 'ホームへ戻る' },
  'err.label': { EN: 'Error 500', JP: 'エラー 500' },
  'err.title': { EN: 'Server error', JP: 'サーバーエラー' },
  'err.desc': {
    EN: 'Try again. If it continues, email us with the time it happened.',
    JP: '再度試してください。続く場合は、発生時刻を添えてメールで連絡してください。',
  },
  'err.retry': { EN: 'Try again', JP: '再試行する' },

  // ---- Per-route document titles ----------------------------------------
  'meta.home.title': {
    EN: 'Neural Point Analytica | Custom software development in Tokyo',
    JP: 'Neural Point Analytica｜東京のソフトウェア開発',
  },
  'meta.home.desc': {
    EN: 'Custom software development in Tokyo: web applications, internal systems, AI systems, data pipelines, analysis and interactive websites.',
    JP: '東京のソフトウェア開発。業務システム、生成AI、データ基盤、Webアプリケーションなどの設計・開発。',
  },
  'meta.work.title': {
    EN: 'Work | Neural Point Analytica',
    JP: '開発事例｜Neural Point Analytica',
  },
  'meta.work.desc': {
    EN: 'Project descriptions from Neural Point Analytica are in preparation. Contact us about completed work.',
    JP: 'Neural Point Analyticaの開発事例は準備中です。完了した案件についてはお問い合わせください。',
  },
  'meta.capabilities.title': {
    EN: 'Capabilities | Neural Point Analytica',
    JP: '開発領域｜Neural Point Analytica',
  },
  'meta.capabilities.desc': {
    EN: 'Web applications, internal systems, AI systems and RAG, data engineering, analysis, prototypes and interactive 3D.',
    JP: 'Webアプリケーション、業務システム、AIシステム・RAG、データ基盤、分析、プロトタイプ、インタラクティブ3D。',
  },
  'meta.studio.title': {
    EN: 'Studio | Neural Point Analytica',
    JP: '私たちについて｜Neural Point Analytica',
  },
  'meta.studio.desc': {
    EN: 'Neural Point Analytica is a software development company in Tokyo. Team and development process.',
    JP: '東京のソフトウェア開発会社 Neural Point Analytica。チームと開発工程。',
  },
  'meta.contact.title': {
    EN: 'Contact | Neural Point Analytica',
    JP: 'お問い合わせ｜Neural Point Analytica',
  },
  'meta.contact.desc': {
    EN: 'Contact Neural Point Analytica. A full specification is not required.',
    JP: 'Neural Point Analyticaへのお問い合わせ。仕様書は不要です。',
  },

  // ---- Footer -----------------------------------------------------------
  'footer.cta': { EN: 'Discuss a project', JP: '開発のご相談' },
  'footer.nav': { EN: 'Pages', JP: 'メニュー' },
  'footer.contact': { EN: 'Contact', JP: 'お問い合わせ' },
  'footer.copy': {
    EN: '© 2026 Neural Point Analytica. All rights reserved.',
    JP: '© 2026 Neural Point Analytica. All rights reserved.',
  },

  // ---- Intro and assistive labels ---------------------------------------
  'intro.loading': { EN: 'Loading', JP: '読み込み中' },
  'intro.skip': { EN: 'Click or scroll to skip', JP: 'クリックまたはスクロールでスキップ' },
  'a11y.footer': { EN: 'Footer', JP: 'フッター' },
  'a11y.linkedin': { EN: '{name} on LinkedIn', JP: '{name}のLinkedIn' },
};

/** Pathname to metadata key. Anything unlisted falls back to the homepage. */
const META_ROUTES: Record<string, string> = {
  '/': 'home',
  '/work': 'work',
  '/capabilities': 'capabilities',
  '/studio': 'studio',
  '/contact': 'contact',
};

const LangContext = createContext<LangContextValue | undefined>(undefined);

/** Server-rendered Japanese documents. The toggle must not replace their titles. */
function isJaRoute(pathname: string): boolean {
  return pathname === '/ja' || pathname.startsWith('/ja/');
}

function documentLang(lang: Lang): 'ja' | 'en' {
  return lang === 'JP' ? 'ja' : 'en';
}

/**
 * Sets `<html lang>` before the page's own layout effects measure type.
 *
 * A passive effect runs too late: display headlines split themselves into
 * lines in a layout effect, and the Japanese sizes only apply while `lang`
 * is `ja`. This component is the provider's first child, so its layout
 * effect runs before the page's.
 */
function DocumentLang({ lang }: { lang: Lang }) {
  useIsomorphicLayoutEffect(() => {
    document.documentElement.lang = documentLang(lang);
  }, [lang]);
  return null;
}

export function LangProvider({ children }: { children: ReactNode }) {
  const lang = useSyncExternalStore(subscribeLang, getLang, getServerLang);
  const pathname = usePathname();

  const t = (key: string): string => {
    const entry = translations[key];
    if (!entry) return key;
    return entry[lang] ?? entry.EN ?? key;
  };

  /* Keep the document language and SEO metadata in sync with the toggle.

     The Metadata API already renders the correct English <title> per route on
     the server, which is what crawlers read. This only covers the client-side
     half: swapping to Japanese, and keeping the title right across a
     client-side navigation. It is keyed on the route so it stops stamping the
     homepage title onto every page. /ja is not part of that: those routes
     are Japanese in the HTML itself, and this effect leaves their titles
     alone.

     Writing to `document.title` once is not enough. React commits the <title>
     element from the route's metadata during hydration, which lands *after*
     this effect and puts the English title back. Rather than race it, the
     observer below re-asserts the translated title whenever something else
     rewrites the head, and the equality guard keeps that from looping. */
  useEffect(() => {
    /* /ja keeps the title and description its server metadata rendered.
       Falling through to `home` would stamp the homepage's English title
       onto a Japanese document, including for a crawler that runs script. */
    if (isJaRoute(pathname)) return;

    const route = META_ROUTES[pathname] ?? 'home';
    const title = t(`meta.${route}.title`);
    const description = t(`meta.${route}.desc`);

    const apply = () => {
      if (document.title !== title) document.title = title;
      const meta = document.querySelector('meta[name="description"]');
      if (meta && meta.getAttribute('content') !== description) {
        meta.setAttribute('content', description);
      }
    };

    apply();

    const observer = new MutationObserver(apply);
    observer.observe(document.head, {
      subtree: true,
      childList: true,
      characterData: true,
    });

    return () => observer.disconnect();
    // `t` is derived from `lang`, so `lang` is the real dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, pathname]);

  return (
    <LangContext.Provider value={{ lang, setLang: writeLang, t }}>
      <DocumentLang lang={lang} />
      {children}
    </LangContext.Provider>
  );
}

export function useLang() {
  const ctx = useContext(LangContext);
  if (!ctx) throw new Error('useLang must be used within a LangProvider');
  return ctx;
}
