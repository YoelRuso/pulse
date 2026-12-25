import type { Content } from './types.js';

export const es: Content = {
  lang: 'es',
  path: '',
  other: { lang: 'en', path: 'en/', label: 'English' },
  meta: {
    title: 'Pulse: mira por dónde va cada mensaje en LocalStack',
    description:
      'Pulse dibuja tu arquitectura de LocalStack y anima en tiempo real cada mensaje que pasa por SNS, SQS, Lambda, S3 y EventBridge. Gratis y de código abierto.',
    image: 'og-es.png',
    imageAlt: 'El lienzo de Pulse, con los mensajes de una tienda pasando por SNS, SQS y Lambda.',
  },
  skip: 'Ir al contenido',
  nav: { code: 'GitHub', download: 'Descargar' },
  hero: {
    title: 'Mira por dónde va cada mensaje',
    text: 'Pulse dibuja tu arquitectura de LocalStack y la anima en tiempo real. Ves qué camino siguió un mensaje, en qué cola espera y dónde falló.',
    download: 'Descargar Pulse',
    code: 'Ver el código',
    note: 'Gratis y de código abierto, para Windows y Linux',
  },
  motion: { pause: 'Pausar animación', play: 'Reanudar animación' },
  stops: [
    {
      title: 'Tu arquitectura se dibuja sola',
      text: 'Pulse pregunta a LocalStack qué hay y pinta cada recurso ya conectado. No tienes que declarar nada ni tocar tu código.',
      detail: 'SNS, SQS, Lambda, S3, EventBridge y Scheduler',
    },
    {
      title: 'Mira dentro de la cola sin tocarla',
      text: 'Ves cuántos mensajes esperan y qué lleva cada uno. Pulse los lee sin consumirlos: tu código los recibe como si nadie hubiera mirado.',
    },
    {
      title: 'Cuando algo falla, ves dónde',
      text: 'La Lambda lo intenta tres veces y el mensaje acaba en la DLQ. El recorrido entero queda a la vista, con los logs de la función.',
    },
    {
      title: 'Corrige y vuelve a enviarlo',
      text: 'Publica en un tópico, envía a una cola, invoca una Lambda o sube un fichero desde el propio lienzo. Y sigue el mensaje hasta el final.',
    },
    {
      title: 'Todo pasa en tu equipo',
      text: 'Pulse rechaza cualquier dirección que no sea local y nunca se conecta a AWS. Lee la carpeta de tu proyecto sin cambiarla.',
      detail:
        'Su única conexión a internet busca versiones nuevas en GitHub, y se puede apagar. El código es abierto, así que puedes comprobarlo.',
    },
  ],
  get: {
    title: 'Pruébalo con tu proyecto',
    text: 'Si aún no tienes LocalStack, Pulse trae una simulación para verlo en marcha.',
    windows: 'Descargar para Windows',
    linux: 'Descargar para Linux',
    note: 'En Linux es un paquete .deb para Debian, Ubuntu y Mint.',
  },
  start: {
    title: 'Primeros pasos',
    steps: [
      {
        title: 'Instala Pulse',
        text: 'En Windows, abre el instalador. Todavía no está firmado, así que avisará de que no reconoce al editor. En Linux, desde la carpeta de descargas:',
        code: 'sudo apt install ./Pulse-*-amd64.deb',
      },
      {
        title: 'Arranca LocalStack',
        text: 'Como lo haces siempre, con tu arquitectura dentro. Pulse lo busca en localhost:4566; si usas otro puerto, cámbialo en el panel Conexión.',
      },
      {
        title: 'Abre tu proyecto',
        text: 'Pulsa «Abrir carpeta…» y elige la raíz del proyecto. Tu arquitectura aparece en el lienzo: manda un mensaje y míralo pasar.',
      },
    ],
  },
  footer: {
    license: 'Licencia MIT',
    author: 'Hecho por Joel Morera Apaza',
    authorUrl: 'https://joelmorera.dev/',
  },
  scene: {
    queued: 'en cola',
    attempt: 'intento',
    send: 'Enviar',
    computer: 'tu equipo',
    api: 'Pedidos',
    stock: 'Inventario',
    body: { order: 'pedido', total: 'total', card: 'caduca' },
    error: 'TarjetaCaducada',
  },
};
