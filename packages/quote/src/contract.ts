import type { Lang } from './types'

export type ContractFacts = {
  proposal: { version: number; date: string }
  total: string
  prepay: string
  rest: string
  prepayPercent: number
  days: number
  warrantyMonths: number
}

export type Clause = { title: string; items: string[] }

/**
 * A plain contract for furniture made to order, to be read by the shop's own lawyer before its
 * first use. Numbers come from the proposal and the shop's settings.
 */
export function contractClauses(lang: Lang, f: ContractFacts): Clause[] {
  return CLAUSES[lang](f)
}

const CLAUSES: Record<Lang, (f: ContractFacts) => Clause[]> = {
  ru: (f) => [
    {
      title: 'Предмет договора',
      items: [
        `Исполнитель изготавливает и устанавливает мебель по индивидуальному заказу, а Заказчик принимает её и оплачивает. Состав, размеры, материалы и цена указаны в коммерческом предложении № ${f.proposal.version} от ${f.proposal.date} и в Приложении 1, которые являются частью договора.`,
        'Размеры уточняются контрольным замером после чистовой отделки помещения. Чертежи подписывает Заказчик; после подписания мебель запускается в производство.',
      ],
    },
    {
      title: 'Цена и порядок оплаты',
      items: [
        `Цена договора: ${f.total}.`,
        `Предоплата ${f.prepayPercent}% (${f.prepay}) вносится при подписании. Остаток (${f.rest}) оплачивается до начала установки.`,
        'Бытовая техника, мойка и смеситель в цену не входят, если они прямо не указаны в Приложении 1.',
      ],
    },
    {
      title: 'Сроки',
      items: [
        `Срок изготовления: ${f.days} рабочих дней со дня, когда внесена предоплата, выполнен контрольный замер и подписаны чертежи.`,
        'Если Заказчик задерживает оплату, согласование чертежей или готовность помещения, срок сдвигается на это время.',
      ],
    },
    {
      title: 'Обязанности сторон',
      items: [
        'Исполнитель изготавливает мебель по подписанным чертежам, доставляет и устанавливает её и сообщает о препятствиях, которые могут сорвать срок.',
        'Заказчик обеспечивает доступ, ровные стены и пол, подведённые вода, канализация, газ и электричество, и сообщает, где проходят скрытые трубы и провода.',
      ],
    },
    {
      title: 'Приёмка',
      items: [
        'По окончании установки стороны подписывают акт. Видимые недостатки записываются в акт с разумным сроком их устранения.',
        'Риск случайной порчи переходит к Заказчику после подписания акта.',
      ],
    },
    {
      title: 'Гарантия',
      items: [
        `Гарантия на мебель: ${f.warrantyMonths} месяцев со дня подписания акта. Гарантия на фурнитуру: по условиям её изготовителя.`,
        'Гарантия не действует при нарушении правил ухода, заливе, перегрузке полок и переделке мебели другими лицами.',
      ],
    },
    {
      title: 'Изменения и отказ',
      items: [
        'Изменения после подписания чертежей оформляются письменно и оплачиваются отдельно; срок при этом может измениться.',
        'При отказе Заказчика он возмещает фактически понесённые расходы Исполнителя. Права потребителя по закону сохраняются.',
      ],
    },
    {
      title: 'Персональные данные',
      items: [
        'Заказчик согласен на обработку имени, телефона и адреса для исполнения этого договора и гарантии. Согласие можно отозвать письменно.',
      ],
    },
    {
      title: 'Прочее',
      items: [
        'За нарушение обязательств стороны отвечают по законодательству Республики Казахстан. Споры решаются переговорами, затем в суде.',
        'Договор составлен в двух экземплярах, по одному для каждой стороны, и действует до исполнения обязательств.',
      ],
    },
  ],
  kk: (f) => [
    {
      title: 'Келісімшарт мәні',
      items: [
        `Орындаушы жеке тапсырыс бойынша жиһаз жасап, орнатады, ал Тапсырыс беруші оны қабылдап, ақысын төлейді. Құрамы, өлшемдері, материалдары мен бағасы ${f.proposal.date} күнгі № ${f.proposal.version} коммерциялық ұсыныста және 1-қосымшада көрсетілген, олар келісімшарттың бөлігі болып табылады.`,
        'Өлшемдер бөлме толық өңделгеннен кейін бақылау өлшеуімен нақтыланады. Сызбаларға Тапсырыс беруші қол қояды, содан кейін жиһаз өндіріске беріледі.',
      ],
    },
    {
      title: 'Бағасы және төлеу тәртібі',
      items: [
        `Келісімшарт бағасы: ${f.total}.`,
        `Алдын ала төлем ${f.prepayPercent}% (${f.prepay}) қол қойған кезде төленеді. Қалғаны (${f.rest}) орнату басталғанға дейін төленеді.`,
        'Тұрмыстық техника, раковина және араластырғыш 1-қосымшада тікелей көрсетілмесе, бағаға кірмейді.',
      ],
    },
    {
      title: 'Мерзімі',
      items: [
        `Жасау мерзімі: алдын ала төлем жасалып, бақылау өлшеуі орындалып, сызбаларға қол қойылған күннен бастап ${f.days} жұмыс күні.`,
        'Тапсырыс беруші төлемді, сызбаны келісуді немесе бөлменің дайындығын кешіктірсе, мерзім сол уақытқа ұзарады.',
      ],
    },
    {
      title: 'Тараптардың міндеттері',
      items: [
        'Орындаушы жиһазды қол қойылған сызбалар бойынша жасайды, жеткізеді, орнатады және мерзімге кедергі болатын жағдайлар туралы хабарлайды.',
        'Тапсырыс беруші кіруді, тегіс қабырға мен еденді, су, кәріз, газ және электр желілерін қамтамасыз етеді және жасырын құбырлар мен сымдардың орнын айтады.',
      ],
    },
    {
      title: 'Қабылдау',
      items: [
        'Орнату аяқталғанда тараптар актіге қол қояды. Көрінетін кемшіліктер жою мерзімімен бірге актіге жазылады.',
        'Кездейсоқ бүліну қаупі актіге қол қойылғаннан кейін Тапсырыс берушіге өтеді.',
      ],
    },
    {
      title: 'Кепілдік',
      items: [
        `Жиһазға кепілдік: актіге қол қойылған күннен бастап ${f.warrantyMonths} ай. Фурнитураға кепілдік: өндірушінің шарттары бойынша.`,
        'Күтім ережелері бұзылғанда, су басқанда, сөрелерге артық жүк салынғанда және жиһазды басқа адамдар өзгерткенде кепілдік жүрмейді.',
      ],
    },
    {
      title: 'Өзгерістер және бас тарту',
      items: [
        'Сызбаға қол қойылғаннан кейінгі өзгерістер жазбаша рәсімделіп, бөлек төленеді; мерзім өзгеруі мүмкін.',
        'Тапсырыс беруші бас тартса, Орындаушының нақты шығындарын өтейді. Тұтынушының заңдағы құқықтары сақталады.',
      ],
    },
    {
      title: 'Жеке деректер',
      items: [
        'Тапсырыс беруші осы келісімшарт пен кепілдікті орындау үшін аты-жөнін, телефонын және мекенжайын өңдеуге келіседі. Келісімді жазбаша қайтарып алуға болады.',
      ],
    },
    {
      title: 'Өзге шарттар',
      items: [
        'Міндеттемелер бұзылса, тараптар Қазақстан Республикасының заңнамасы бойынша жауап береді. Даулар келіссөзбен, кейін сотта шешіледі.',
        'Келісімшарт екі данада жасалды, әр тарапқа бір данадан, және міндеттемелер орындалғанға дейін күшінде болады.',
      ],
    },
  ],
  zh: (f) => [
    {
      title: '合同标的',
      items: [
        `承揽方按定制要求制作并安装家具，定作方验收并付款。内容、尺寸、材料和价格以 ${f.proposal.date} 第 ${f.proposal.version} 版报价方案及附件一为准，二者为合同的组成部分。`,
        '尺寸以房间装修完成后的复尺为准。图纸由定作方签字，签字后开始生产。',
      ],
    },
    {
      title: '价款与付款',
      items: [
        `合同总价：${f.total}。`,
        `签约时支付预付款 ${f.prepayPercent}%（${f.prepay}）；余款（${f.rest}）在开始安装前付清。`,
        '附件一未写明的家电、水槽、龙头不包含在价款内。',
      ],
    },
    {
      title: '工期',
      items: [
        `制作工期：自预付款到账、复尺完成且图纸签字之日起 ${f.days} 个工作日。`,
        '定作方延迟付款、确认图纸或未备好现场的，工期相应顺延。',
      ],
    },
    {
      title: '双方义务',
      items: [
        '承揽方按签字图纸制作、送货、安装，并及时告知可能影响工期的情况。',
        '定作方保证可以进场，墙地面平整，水、排水、燃气、电已到位，并告知暗管暗线位置。',
      ],
    },
    {
      title: '验收',
      items: [
        '安装完成后双方签署验收单。可见问题写入验收单并约定合理的整改期限。',
        '签署验收单后，意外损坏的风险由定作方承担。',
      ],
    },
    {
      title: '保修',
      items: [
        `家具保修 ${f.warrantyMonths} 个月，自签署验收单之日起算。五金按其厂家条款保修。`,
        '使用保养不当、泡水、超载、他人改动的，不在保修范围内。',
      ],
    },
    {
      title: '变更与解除',
      items: [
        '图纸签字后的变更须书面确认并另行计价，工期可能调整。',
        '定作方取消订单的，应赔偿承揽方实际发生的费用。消费者依法享有的权利不受影响。',
      ],
    },
    {
      title: '个人信息',
      items: ['定作方同意为履行本合同及保修而处理其姓名、电话和地址；可书面撤回同意。'],
    },
    {
      title: '其他',
      items: [
        '违约责任按哈萨克斯坦共和国法律执行。争议先协商，协商不成的提交法院。',
        '本合同一式两份，双方各执一份，至义务履行完毕为止有效。',
      ],
    },
  ],
  en: (f) => [
    {
      title: 'Subject',
      items: [
        `The Contractor makes and installs furniture to the Customer's individual order, and the Customer accepts it and pays. Contents, sizes, materials and price are those of proposal no. ${f.proposal.version} of ${f.proposal.date} and of Annex 1, which are part of this contract.`,
        'Sizes are confirmed by a control survey once the room is finished. The Customer signs the drawings; production starts after that.',
      ],
    },
    {
      title: 'Price and payment',
      items: [
        `Contract price: ${f.total}.`,
        `A prepayment of ${f.prepayPercent}% (${f.prepay}) is due on signing. The rest (${f.rest}) is due before installation starts.`,
        'Appliances, sink and tap are not included unless Annex 1 names them.',
      ],
    },
    {
      title: 'Time',
      items: [
        `Production takes ${f.days} working days from the day the prepayment is received, the control survey is done and the drawings are signed.`,
        'If the Customer delays payment, approval of the drawings or the room, the time is extended accordingly.',
      ],
    },
    {
      title: 'Duties',
      items: [
        'The Contractor makes the furniture to the signed drawings, delivers and installs it, and reports anything that could delay it.',
        'The Customer provides access, even walls and floor, water, drainage, gas and power in place, and says where hidden pipes and cables run.',
      ],
    },
    {
      title: 'Acceptance',
      items: [
        'After installation the parties sign an acceptance act. Visible defects are listed in it with a reasonable time to repair them.',
        'The risk of accidental damage passes to the Customer when the act is signed.',
      ],
    },
    {
      title: 'Warranty',
      items: [
        `Furniture: ${f.warrantyMonths} months from the acceptance act. Hardware: on its maker's terms.`,
        'The warranty does not cover misuse, flooding, overloaded shelves or changes made by others.',
      ],
    },
    {
      title: 'Changes and cancellation',
      items: [
        'Changes after the drawings are signed are agreed in writing and paid separately, and may change the time.',
        "A Customer who cancels reimburses the Contractor's actual expenses. Statutory consumer rights are not affected.",
      ],
    },
    {
      title: 'Personal data',
      items: [
        'The Customer agrees to the processing of their name, phone and address to perform this contract and its warranty. The consent may be withdrawn in writing.',
      ],
    },
    {
      title: 'Other',
      items: [
        'Liability follows the law of the Republic of Kazakhstan. Disputes are settled by negotiation, then in court.',
        'There are two copies, one for each party. The contract is in force until the obligations are performed.',
      ],
    },
  ],
}
