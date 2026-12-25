module.exports = function createDialog(sql) {
  function detectLanguage(message, previous = 'ru') {
    const text = message.toLowerCase();

    if (/[ңөүқғҗһ]/i.test(text) ||
        /(салам|саламатсызбы|керек|оңдоо|тетик|баасы|кандай|рахмат)/i.test(text)) {
      return 'kg';
    }

    if (/\b(здравствуйте|привет|ремонт|запчасти|нужно|сколько|цена|спасибо)\b/i.test(text)) {
      return 'ru';
    }

    return previous;
  }

  return async function handleMessage(phone, message) {
    if (!phone || !message || !String(message).trim()) {
      throw new Error('Не указан телефон или сообщение');
    }

    const text = String(message).trim();
    const existing = await sql`
      SELECT * FROM conversations WHERE phone = ${phone}
    `;

    let conversation = existing[0];

    if (!conversation) {
      const language = detectLanguage(text);
      const created = await sql`
        INSERT INTO conversations (phone, language, stage)
        VALUES (${phone}, ${language}, 'choose_type')
        RETURNING *
      `;
      conversation = created[0];
    }

    const language = detectLanguage(text, conversation.language || 'ru');
    const isKg = language === 'kg';
    const say = (ru, kg) => isKg ? kg : ru;

    let stage = conversation.stage;
    let requestType = conversation.request_type;
    let description = conversation.description || '';
    let customerName = conversation.customer_name || '';
    let reply = '';

    if (stage === 'done') {
      stage = 'choose_type';
      requestType = null;
      description = '';
      customerName = '';
    }

    if (stage === 'choose_type') {
      const lower = text.toLowerCase();

      if (/(ремонт|почин|слом|оңдоо|оңдоп)/i.test(lower)) {
        requestType = isKg ? 'Оңдоо' : 'Ремонт';
        stage = 'ask_equipment';
        reply = say(
          'Хорошо! Какую технику нужно отремонтировать? Напишите модель, если знаете.',
          'Жакшы! Кайсы техниканы оңдоо керек? Моделин билсеңиз, жазыңыз.'
        );
      } else if (/(запчаст|детал|тетик|бөлүк)/i.test(lower)) {
        requestType = isKg ? 'Тетиктер' : 'Запчасти';
        stage = 'ask_equipment';
        reply = say(
          'Какая запчасть вам нужна и для какой модели техники?',
          'Сизге кайсы тетик керек жана ал кайсы техниканын модели үчүн?'
        );
      } else {
        reply = say(
          'Здравствуйте! Это SAPAT SERVIS. Вас интересуют запчасти или ремонт техники?',
          'Саламатсызбы! Бул SAPAT SERVIS. Сизди тетиктер кызыктырабы же техниканы оңдоо кызматыбы?'
        );
      }
    } else if (stage === 'ask_equipment') {
      description = text;
      stage = 'ask_problem';
      reply = say(
        'Понял. Расскажите подробнее: какая неисправность или какая именно деталь вам нужна?',
        'Түшүндүм. Көйгөйдү кененирээк айтып бериңизчи: кандай бузулуу бар же кайсы тетик керек?'
      );
    } else if (stage === 'ask_problem') {
      description += '. ' + text;
      stage = 'ask_name';

      reply = requestType === 'Ремонт' || requestType === 'Оңдоо'
        ? say(
            'Спасибо! Предварительная стоимость ремонта — от 500 до 1500 сомов. Точная цена зависит от неисправности и определяется после диагностики. Как вас зовут?',
            'Рахмат! Оңдоонун алдын ала баасы 500 сомдон 1500 сомго чейин. Так баасы бузулууну текшергенден кийин аныкталат. Атыңыз ким?'
          )
        : say(
            'Спасибо! Проверим наличие и стоимость подходящей запчасти. Как вас зовут?',
            'Рахмат! Керектүү тетиктин бар-жогун жана баасын тактайбыз. Атыңыз ким?'
          );
    } else if (stage === 'ask_name') {
      customerName = text;

      const customer = await sql`
        INSERT INTO customers (name, phone, language)
        VALUES (${customerName}, ${phone}, ${language})
        RETURNING id
      `;

      const request = await sql`
        INSERT INTO service_requests
          (customer_id, request_type, description, status)
        VALUES
          (${customer[0].id}, ${requestType}, ${description}, 'pending')
        RETURNING id
      `;

      stage = 'done';
      reply = say(
        `Спасибо, ${customerName}! Ваша заявка №${request[0].id} принята. Мы свяжемся с вами. Работаем ежедневно с 10:00 до 18:00.`,
        `Рахмат, ${customerName}! Сиздин №${request[0].id} кайрылууңуз кабыл алынды. Биз сиз менен байланышабыз. Күн сайын саат 10:00дөн 18:00гө чейин иштейбиз.`
      );
    }

    await sql`
      INSERT INTO conversations
        (phone, language, stage, request_type, customer_name, description)
      VALUES
        (${phone}, ${language}, ${stage}, ${requestType},
         ${customerName}, ${description})
      ON CONFLICT (phone) DO UPDATE SET
        language = EXCLUDED.language,
        stage = EXCLUDED.stage,
        request_type = EXCLUDED.request_type,
        customer_name = EXCLUDED.customer_name,
        description = EXCLUDED.description,
        updated_at = NOW()
    `;

    return { reply, language, stage };
  };
};
