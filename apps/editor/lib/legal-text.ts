import type { Lang } from '@kitchen/quote/messages'

/**
 * The terms of use and the privacy note, in plain words and in the four languages of the app.
 * A draft until a lawyer in Kazakhstan has read it; the pages say so at the top.
 *
 * Kept here rather than in the messages: these are documents, read top to bottom, not labels.
 */
export const LEGAL_UPDATED = '2026-11-28'

export type LegalDoc = {
  title: string
  intro: string
  sections: { heading: string; items: string[] }[]
}

export const TERMS: Record<Lang, LegalDoc> = {
  zh: {
    title: '用户协议',
    intro:
      'Kitchen Studio 是给定制家具门店做设计和报价的软件。使用它，就表示你同意下面这些规定。这里用的是平实的话，不是法律术语。',
    sections: [
      {
        heading: '账号',
        items: [
          '没有自助注册：门店或设计师在网站上申请开通，由平台管理员开通账号；员工账号由店主添加。',
          '一个账号只给一个人用，密码自己保管，不要告诉别人。',
          '店主对本店员工在软件里做的事负责。',
        ],
      },
      {
        heading: '费用和使用期限',
        items: [
          '门店和设计师免费使用设计、报价、把方案发给客户和生成采购单这些功能。',
          '平台管理员可以给某个账号设定使用期限。到期后仍然可以登录、查看和下载已有的内容，但不能再修改或新建；要继续使用，请联系平台管理员。',
        ],
      },
      {
        heading: '你的内容',
        items: [
          '项目、价格表、客户资料、上传的图片和模型都属于门店。',
          '你上传的东西，你要有权使用。比如开发商的户型图、别人做的三维模型，要有对方的许可。',
          '我们只为了让软件正常工作而存储和处理这些内容。',
        ],
      },
      {
        heading: '报价和客户方案',
        items: [
          '报价是按门店自己填的价格算出来的。软件不保证价格、尺寸和用量一定准确，下料和施工前请按实物核对。',
          '客户在方案页上点"确认"不是电子签名，也不是付款。正式合同要另外签。',
        ],
      },
      {
        heading: '不允许做的事',
        items: [
          '用别人的账号登录，或者试图查看别家门店的数据。',
          '上传违法的内容，或者你没有权利使用的内容。',
          '用程序大量请求，影响别人正常使用。',
        ],
      },
      {
        heading: '服务会变化',
        items: [
          '软件现在处于测试阶段，功能会调整，也可能出错或暂停。',
          '重要的资料请自己定期下载备份。',
          '违反这些规定的门店，平台管理员可以暂停使用。',
        ],
      },
      {
        heading: '责任',
        items: [
          '在法律允许的范围内，我们不对因使用软件而产生的间接损失负责。具体以哈萨克斯坦的法律为准。',
        ],
      },
      {
        heading: '有问题找谁',
        items: ['联系平台管理员，或者点编辑器顶栏右侧的"反馈"按钮留言。'],
      },
    ],
  },
  en: {
    title: 'Terms of use',
    intro:
      'Kitchen Studio is software for made-to-measure furniture shops to design and quote. By using it you agree to the rules below, written in plain words rather than legal ones.',
    sections: [
      {
        heading: 'Accounts',
        items: [
          'There is no self sign-up: a shop or a designer asks for access on the site and the platform administrator opens the account; the owner adds the staff.',
          'One account is for one person. Keep your password to yourself.',
          'The owner answers for what the shop’s staff do in the app.',
        ],
      },
      {
        heading: 'Price and access',
        items: [
          'Shops and designers use it free of charge to design, price, send proposals to customers and make purchase orders for suppliers.',
          'The platform administrator may set an end date on an account. After it you can still sign in, look at and download what is there, but not change or add anything; to carry on, ask the platform administrator.',
        ],
      },
      {
        heading: 'Your content',
        items: [
          'Projects, price lists, customer details and the pictures and models you upload belong to the shop.',
          'You must have the right to use what you upload: a developer’s floor plan or someone else’s 3D model needs their permission.',
          'We store and process it only so that the app works.',
        ],
      },
      {
        heading: 'Quotes and proposals',
        items: [
          'A quote is worked out from the prices the shop entered. The app does not promise that prices, sizes or quantities are right; check them against the real thing before cutting or building.',
          'A customer pressing “Confirm” on a proposal is not an electronic signature and not a payment. A proper contract is signed separately.',
        ],
      },
      {
        heading: 'Not allowed',
        items: [
          'Signing in as someone else, or trying to see another shop’s data.',
          'Uploading anything unlawful, or anything you have no right to use.',
          'Sending requests by script in amounts that get in other people’s way.',
        ],
      },
      {
        heading: 'The service changes',
        items: [
          'The app is being tested: features change, and it may fail or stop for a while.',
          'Download copies of what matters to you from time to time.',
          'The platform administrator may pause a shop that breaks these rules.',
        ],
      },
      {
        heading: 'Liability',
        items: [
          'As far as the law allows, we are not liable for indirect losses from using the app. The law of Kazakhstan applies.',
        ],
      },
      {
        heading: 'Questions',
        items: [
          'Ask the platform administrator, or use the “Feedback” button at the right of the editor’s top bar.',
        ],
      },
    ],
  },
  ru: {
    title: 'Пользовательское соглашение',
    intro:
      'Kitchen Studio — программа для мебельных салонов и цехов: проектирование и расчёт стоимости. Пользуясь ею, вы соглашаетесь с правилами ниже. Они написаны простыми словами, а не юридическим языком.',
    sections: [
      {
        heading: 'Учётные записи',
        items: [
          'Самостоятельной регистрации нет: салон или дизайнер оставляет заявку на подключение на сайте, и администратор платформы подключает его; сотрудников добавляет владелец.',
          'Одна учётная запись — для одного человека. Не сообщайте пароль другим.',
          'Владелец отвечает за то, что делают в программе сотрудники его салона.',
        ],
      },
      {
        heading: 'Стоимость и срок доступа',
        items: [
          'Салоны и дизайнеры пользуются программой бесплатно: проектирование, расчёт цены, отправка предложений клиентам и заказы поставщикам.',
          'Администратор платформы может установить учётной записи срок доступа. После него можно входить, смотреть и скачивать то, что уже есть, но нельзя ничего менять и добавлять; чтобы продолжить, обратитесь к администратору платформы.',
        ],
      },
      {
        heading: 'Ваши материалы',
        items: [
          'Проекты, прайс-листы, данные клиентов, загруженные картинки и модели принадлежат салону.',
          'У вас должно быть право на то, что вы загружаете: на планировку застройщика или чужую 3D-модель нужно разрешение их владельца.',
          'Мы храним и обрабатываем эти материалы только для того, чтобы программа работала.',
        ],
      },
      {
        heading: 'Сметы и предложения',
        items: [
          'Смета считается по ценам, которые ввёл сам салон. Программа не гарантирует точность цен, размеров и количества; перед раскроем и монтажом сверяйте с натурой.',
          'Нажатие клиентом «Подтвердить» на странице предложения — не электронная подпись и не оплата. Договор заключается отдельно.',
        ],
      },
      {
        heading: 'Что запрещено',
        items: [
          'Входить под чужой учётной записью или пытаться увидеть данные другого салона.',
          'Загружать незаконные материалы или то, на что у вас нет прав.',
          'Отправлять автоматические запросы в таком количестве, что это мешает другим.',
        ],
      },
      {
        heading: 'Сервис меняется',
        items: [
          'Программа сейчас в тестировании: функции меняются, возможны ошибки и перерывы.',
          'Время от времени скачивайте копии важных данных.',
          'Администратор платформы может приостановить салон, нарушающий эти правила.',
        ],
      },
      {
        heading: 'Ответственность',
        items: [
          'В пределах, допускаемых законом, мы не отвечаем за косвенные убытки от использования программы. Применяется законодательство Республики Казахстан.',
        ],
      },
      {
        heading: 'Вопросы',
        items: [
          'Обращайтесь к администратору платформы или нажмите кнопку «Отзыв» справа в верхней панели редактора.',
        ],
      },
    ],
  },
  kk: {
    title: 'Пайдаланушы келісімі',
    intro:
      'Kitchen Studio — жиһаз дүкендері мен цехтарына арналған бағдарлама: жобалау және бағасын есептеу. Оны пайдалану арқылы сіз төмендегі ережелермен келісесіз. Олар заң тілімен емес, қарапайым сөзбен жазылған.',
    sections: [
      {
        heading: 'Тіркелгілер',
        items: [
          'Өздігінен тіркелу жоқ: салон немесе дизайнер сайтта қосылуға өтінім қалдырады, платформа әкімшісі оны қосады; қызметкерлерді иесі қосады.',
          'Бір тіркелгі — бір адамға. Құпиясөзді басқаларға айтпаңыз.',
          'Дүкен иесі өз қызметкерлерінің бағдарламадағы әрекеттеріне жауап береді.',
        ],
      },
      {
        heading: 'Құны және қолжетімділік мерзімі',
        items: [
          'Салондар мен дизайнерлер бағдарламаны тегін пайдаланады: жобалау, бағаны есептеу, клиенттерге ұсыныс жіберу және жеткізушілерге тапсырыс.',
          'Платформа әкімшісі тіркелгіге қолжетімділік мерзімін қоя алады. Ол аяқталғаннан кейін кіруге, бар нәрсені қарауға және жүктеп алуға болады, бірақ өзгертуге және қосуға болмайды; жалғастыру үшін платформа әкімшісіне хабарласыңыз.',
        ],
      },
      {
        heading: 'Сіздің материалдарыңыз',
        items: [
          'Жобалар, баға парақтары, клиент деректері, жүктелген суреттер мен модельдер дүкенге тиесілі.',
          'Жүктейтін нәрсеңізге құқығыңыз болуы керек: құрылыс салушының жоспарына немесе біреудің 3D-моделіне иесінің рұқсаты қажет.',
          'Біз бұл материалдарды тек бағдарлама жұмыс істеуі үшін сақтаймыз және өңдейміз.',
        ],
      },
      {
        heading: 'Сметалар мен ұсыныстар',
        items: [
          'Смета дүкеннің өзі енгізген бағамен есептеледі. Бағдарлама баға, өлшем және саны дәл екеніне кепілдік бермейді; кесу мен монтаж алдында нақты затпен салыстырыңыз.',
          'Клиенттің ұсыныс бетінде «Растау» түймесін басуы — электрондық қолтаңба да, төлем де емес. Шарт бөлек жасалады.',
        ],
      },
      {
        heading: 'Не істеуге болмайды',
        items: [
          'Біреудің тіркелгісімен кіру немесе басқа дүкеннің деректерін көруге тырысу.',
          'Заңсыз материалдарды немесе құқығыңыз жоқ нәрсені жүктеу.',
          'Басқаларға кедергі келтіретіндей көп автоматты сұраулар жіберу.',
        ],
      },
      {
        heading: 'Қызмет өзгереді',
        items: [
          'Бағдарлама қазір сынақта: мүмкіндіктер өзгереді, қателер мен үзілістер болуы мүмкін.',
          'Маңызды деректердің көшірмесін анда-санда жүктеп алып тұрыңыз.',
          'Платформа әкімшісі осы ережелерді бұзған дүкенді тоқтата алады.',
        ],
      },
      {
        heading: 'Жауапкершілік',
        items: [
          'Заң рұқсат еткен шекте біз бағдарламаны пайдаланудан туған жанама шығындарға жауап бермейміз. Қазақстан Республикасының заңнамасы қолданылады.',
        ],
      },
      {
        heading: 'Сұрақтар',
        items: [
          'Платформа әкімшісіне хабарласыңыз немесе редактордың жоғарғы панеліндегі оң жақтағы «Пікір» түймесін басыңыз.',
        ],
      },
    ],
  },
}

export const PRIVACY: Record<Lang, LegalDoc> = {
  zh: {
    title: '隐私说明',
    intro: '这里说清楚 Kitchen Studio 存了什么、不做什么、数据放在哪、谁能看到，以及怎么删除。',
    sections: [
      {
        heading: '我们存什么',
        items: [
          '门店账号：登录名（邮箱或短名）、名字、加密后的密码（不存原密码）、最后登录时间。',
          '门店的工作内容：项目和设计、价格表、订单和收款记录、操作记录。',
          '客户资料：门店填写的客户姓名、电话和地址，以及客户在方案页确认时留下的姓名和电话。',
          '上传的文件：户型图、效果图和全景图、门店素材的图片和三维模型。',
          '出错记录：出错页面的路径（不含网址参数，客户链接里的密钥会去掉）、浏览器名称和版本、错误的前几行。不含客户资料和方案内容。',
          '步骤计数：每家门店每天建了几个项目、导入了几次户型、出了几份方案、发给客户几次。只有次数。',
          '反馈：你写的内容、你的名字，以及你选择附带时的页面地址。',
          '开通申请：门店或设计师名称、联系人、电话和城市，只用来联系你开通账号，只有平台管理员看得到。',
        ],
      },
      {
        heading: '我们不做什么',
        items: [
          '不卖数据，不拿数据做广告。页面上没有广告，也没有第三方统计代码。',
          '读户型图上的字，默认在你自己的浏览器里完成，图片不会为此发到别处。只有服务器管理员另外开启了服务器端读图时，户型图才会发给所配置的识别服务。',
          '不发营销邮件或短信。',
        ],
      },
      {
        heading: '数据放在哪',
        items: [
          '放在门店租用的服务器上。每家门店有自己的文件夹，各店的数据互不相通。',
          '备份由服务器管理员安排。',
        ],
      },
      {
        heading: '谁能看到',
        items: [
          '店主：本店的全部内容，包括进货价和毛利。',
          '员工：本店的项目、报价和订单，看不到进货价和毛利。',
          '平台管理员：门店列表（店名、人数、店主登录名、最后登录时间、使用期限（如有））、出错记录、步骤计数和反馈；看不到门店的项目、价格和客户资料。',
          '客户：只看到门店发给他的那一份方案。门店选了"只看总价"时，明细根本不会发到客户手机上。',
          '能登录服务器本身的人（服务器管理员）在技术上能看到服务器上的文件。',
        ],
      },
      {
        heading: '保留多久',
        items: [
          '项目和客户资料一直保留，直到门店删除。',
          '出错记录和反馈每家门店各只留最近 200 条，步骤计数只留最近 60 天。',
        ],
      },
      {
        heading: '怎么删除',
        items: [
          '删除项目时，它的客户资料、方案、效果图和链接会一起删除。',
          '员工账号由店主在"团队"里删除。整家门店停用并删除数据，请联系平台管理员。',
          '客户想删除自己的信息，请联系给他发方案的门店。',
        ],
      },
      {
        heading: 'Cookie',
        items: ['只用两种：保持登录的 Cookie 和记住界面语言的 Cookie。没有广告或跟踪 Cookie。'],
      },
    ],
  },
  en: {
    title: 'Privacy',
    intro:
      'What Kitchen Studio keeps, what it does not do, where the data lives, who can see it, and how to delete it.',
    sections: [
      {
        heading: 'What we keep',
        items: [
          'Shop accounts: the login (an email or a short name), the name, the password in hashed form (never the password itself), the time of the last sign-in.',
          'The shop’s work: projects and designs, price lists, orders and payments, a log of actions.',
          'Customer details: the customer’s name, phone and address as the shop enters them, and the name and phone a customer leaves when confirming a proposal.',
          'Uploaded files: floor plans, renders and panoramas, the pictures and 3D models of a shop’s own materials.',
          'Error records: the path of the page that broke (without address parameters, and without the key in a customer’s link), the browser’s name and version, the first lines of the error. No customer details, no designs.',
          'Step counts: how many projects each shop created a day, how many plans it imported, proposals it made and sent. Numbers only.',
          'Feedback: what you wrote, your name, and the page address if you chose to include it.',
          'Requests for access: the name of the shop or designer, the contact person, phone and town, used only to get in touch about the request and seen only by the platform administrator.',
        ],
      },
      {
        heading: 'What we do not do',
        items: [
          'We do not sell data or use it for advertising. There are no ads and no third-party analytics on the pages.',
          'The text on a floor plan picture is read in your own browser by default; the picture is not sent anywhere for it. Only if the server’s administrator turns on server-side reading is a plan sent to the reading service they set up.',
          'We send no marketing emails or messages.',
        ],
      },
      {
        heading: 'Where the data lives',
        items: [
          'On the server the shops rent. Each shop has its own folder; shops cannot see into each other’s.',
          'Backups are arranged by the server’s administrator.',
        ],
      },
      {
        heading: 'Who can see it',
        items: [
          'The owner: everything of the shop, purchase prices and margin included.',
          'Staff: the shop’s projects, quotes and orders, without purchase prices or margin.',
          'The platform administrator: the list of shops (name, number of people, owner’s login, last sign-in, end date if any), error records, step counts and feedback; not the shops’ projects, prices or customers.',
          'A customer: only the proposal the shop sent them. When the shop chose “total only”, the details never reach the customer’s phone.',
          'Whoever can sign in to the server itself (its administrator) can technically see the files on it.',
        ],
      },
      {
        heading: 'How long it is kept',
        items: [
          'Projects and customer details stay until the shop deletes them.',
          'Each shop keeps only its latest 200 error records and 200 feedback notes, and step counts for the last 60 days.',
        ],
      },
      {
        heading: 'How to delete',
        items: [
          'Deleting a project deletes its customer details, proposals, renders and links with it.',
          'The owner removes staff accounts under “Team”. To close a whole shop and delete its data, ask the platform administrator.',
          'A customer who wants their details removed should ask the shop that sent the proposal.',
        ],
      },
      {
        heading: 'Cookies',
        items: [
          'Two only: one that keeps you signed in and one that remembers the language. No advertising or tracking cookies.',
        ],
      },
    ],
  },
  ru: {
    title: 'Конфиденциальность',
    intro:
      'Что хранит Kitchen Studio, чего не делает, где лежат данные, кто их видит и как их удалить.',
    sections: [
      {
        heading: 'Что мы храним',
        items: [
          'Учётные записи салона: логин (e-mail или короткое имя), имя, пароль в зашифрованном виде (сам пароль не хранится), время последнего входа.',
          'Работу салона: проекты, прайс-листы, заказы и оплаты, журнал действий.',
          'Данные клиентов: имя, телефон и адрес клиента, которые ввёл салон, а также имя и телефон, которые клиент оставил при подтверждении предложения.',
          'Загруженные файлы: планировки, визуализации и панорамы, картинки и 3D-модели собственных материалов салона.',
          'Записи об ошибках: путь страницы, где произошла ошибка (без параметров адреса и без ключа из ссылки клиента), название и версия браузера, первые строки ошибки. Без данных клиентов и без проектов.',
          'Счётчики шагов: сколько проектов салон создал за день, сколько раз загрузил планировку, сколько предложений сделал и отправил. Только числа.',
          'Отзывы: ваш текст, ваше имя и адрес страницы, если вы решили его приложить.',
          'Заявки на подключение: название салона или имя дизайнера, контактное лицо, телефон и город — только чтобы связаться с вами по заявке; их видит только администратор платформы.',
        ],
      },
      {
        heading: 'Чего мы не делаем',
        items: [
          'Не продаём данные и не используем их для рекламы. На страницах нет рекламы и сторонних счётчиков.',
          'Надписи на картинке планировки по умолчанию распознаются в вашем собственном браузере, картинка для этого никуда не отправляется. Только если администратор сервера отдельно включил распознавание на сервере, планировка отправляется в настроенный им сервис.',
          'Не рассылаем рекламные письма и сообщения.',
        ],
      },
      {
        heading: 'Где лежат данные',
        items: [
          'На сервере, который арендуют салоны. У каждого салона своя папка, салоны не видят данные друг друга.',
          'Резервные копии настраивает администратор сервера.',
        ],
      },
      {
        heading: 'Кто их видит',
        items: [
          'Владелец: всё по своему салону, включая закупочные цены и наценку.',
          'Сотрудники: проекты, сметы и заказы салона, без закупочных цен и наценки.',
          'Администратор платформы: список салонов (название, число людей, логин владельца, последний вход, срок доступа, если он есть), записи об ошибках, счётчики шагов и отзывы; проекты, цены и клиентов салонов он не видит.',
          'Клиент: только то предложение, которое ему отправил салон. Если салон выбрал «только итог», подробности на телефон клиента вообще не передаются.',
          'Тот, кто может войти на сам сервер (его администратор), технически видит файлы на нём.',
        ],
      },
      {
        heading: 'Как долго хранится',
        items: [
          'Проекты и данные клиентов хранятся, пока салон их не удалит.',
          'Записей об ошибках и отзывов у каждого салона хранится не больше 200 последних, счётчики шагов — за последние 60 дней.',
        ],
      },
      {
        heading: 'Как удалить',
        items: [
          'При удалении проекта вместе с ним удаляются данные клиента, предложения, визуализации и ссылки.',
          'Учётные записи сотрудников удаляет владелец в разделе «Команда». Чтобы закрыть салон целиком и удалить его данные, обратитесь к администратору платформы.',
          'Клиент, который хочет удалить свои данные, может обратиться в салон, приславший ему предложение.',
        ],
      },
      {
        heading: 'Cookie',
        items: [
          'Только два: один, чтобы вы оставались в системе, и один, чтобы запомнить язык. Рекламных и следящих cookie нет.',
        ],
      },
    ],
  },
  kk: {
    title: 'Құпиялылық',
    intro:
      'Kitchen Studio не сақтайды, не істемейді, деректер қайда тұрады, оларды кім көреді және қалай жоюға болады.',
    sections: [
      {
        heading: 'Біз не сақтаймыз',
        items: [
          'Дүкен тіркелгілері: логин (e-mail немесе қысқа атау), аты, шифрланған құпиясөз (құпиясөздің өзі сақталмайды), соңғы кірген уақыты.',
          'Дүкеннің жұмысы: жобалар, баға парақтары, тапсырыстар мен төлемдер, әрекеттер журналы.',
          'Клиент деректері: дүкен енгізген клиенттің аты, телефоны мен мекенжайы, сондай-ақ клиент ұсынысты растағанда қалдырған аты мен телефоны.',
          'Жүктелген файлдар: жоспарлар, визуализациялар мен панорамалар, дүкеннің өз материалдарының суреттері мен 3D-модельдері.',
          'Қателер жазбалары: қате болған беттің жолы (мекенжай параметрлерінсіз, клиент сілтемесіндегі кілтсіз), браузердің аты мен нұсқасы, қатенің алғашқы жолдары. Клиент деректері мен жобалар жоқ.',
          'Қадамдар есебі: дүкен күніне неше жоба құрды, жоспарды неше рет жүктеді, неше ұсыныс жасап, жіберді. Тек сандар.',
          'Пікірлер: сіздің мәтініңіз, атыңыз және қосуды таңдасаңыз — бет мекенжайы.',
          'Қосылуға өтінімдер: салон атауы немесе дизайнердің аты, байланыс тұлғасы, телефон және қала — тек өтінім бойынша хабарласу үшін; оларды тек платформа әкімшісі көреді.',
        ],
      },
      {
        heading: 'Біз не істемейміз',
        items: [
          'Деректерді сатпаймыз және жарнамаға пайдаланбаймыз. Беттерде жарнама да, бөгде есептегіштер де жоқ.',
          'Жоспар суретіндегі жазулар әдепкі бойынша өз браузеріңізде оқылады, сурет ол үшін ешқайда жіберілмейді. Тек сервер әкімшісі серверде оқуды бөлек қосса ғана, жоспар ол баптаған қызметке жіберіледі.',
          'Жарнамалық хаттар мен хабарламалар жібермейміз.',
        ],
      },
      {
        heading: 'Деректер қайда тұрады',
        items: [
          'Дүкендер жалға алған серверде. Әр дүкеннің өз қалтасы бар, дүкендер бір-бірінің деректерін көрмейді.',
          'Сақтық көшірмелерді сервер әкімшісі баптайды.',
        ],
      },
      {
        heading: 'Оларды кім көреді',
        items: [
          'Дүкен иесі: өз дүкенінің бәрін, соның ішінде сатып алу бағасы мен үстемені.',
          'Қызметкерлер: дүкеннің жобаларын, сметаларын және тапсырыстарын, сатып алу бағасы мен үстемесіз.',
          'Платформа әкімшісі: дүкендер тізімін (атауы, адам саны, иесінің логині, соңғы кіруі, бар болса қолжетімділік мерзімі), қателер жазбаларын, қадамдар есебін және пікірлерді; дүкендердің жобаларын, бағаларын және клиенттерін көрмейді.',
          'Клиент: дүкен өзіне жіберген ұсынысты ғана. Дүкен «тек қорытынды» таңдаса, толық мәлімет клиенттің телефонына мүлде жіберілмейді.',
          'Сервердің өзіне кіре алатын адам (оның әкімшісі) техникалық тұрғыдан ондағы файлдарды көре алады.',
        ],
      },
      {
        heading: 'Қанша уақыт сақталады',
        items: [
          'Жобалар мен клиент деректері дүкен жойғанша сақталады.',
          'Әр дүкенде қателер жазбалары мен пікірлердің соңғы 200-і ғана, қадамдар есебі соңғы 60 күн ғана сақталады.',
        ],
      },
      {
        heading: 'Қалай жоюға болады',
        items: [
          'Жобаны жойғанда онымен бірге клиент деректері, ұсыныстар, визуализациялар мен сілтемелер жойылады.',
          'Қызметкерлер тіркелгілерін иесі «Команда» бөлімінде жояды. Дүкенді толығымен жауып, деректерін жою үшін платформа әкімшісіне хабарласыңыз.',
          'Өз деректерін жойғысы келетін клиент өзіне ұсыныс жіберген дүкенге хабарласа алады.',
        ],
      },
      {
        heading: 'Cookie',
        items: [
          'Тек екеуі: жүйеде қалуыңыз үшін біреуі және тілді есте сақтау үшін біреуі. Жарнамалық және бақылайтын cookie жоқ.',
        ],
      },
    ],
  },
}
