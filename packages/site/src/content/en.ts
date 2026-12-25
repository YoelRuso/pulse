import type { Content } from './types.js';

export const en: Content = {
  lang: 'en',
  path: 'en/',
  other: { lang: 'es', path: '', label: 'Español' },
  meta: {
    title: 'Pulse: see where every message goes in LocalStack',
    description:
      'Pulse draws your LocalStack architecture and animates every message through SNS, SQS, Lambda, S3 and EventBridge in real time. Free and open source.',
    image: 'og-en.png',
    imageAlt: 'The Pulse canvas, with a shop’s messages moving through SNS, SQS and Lambda.',
  },
  skip: 'Skip to content',
  nav: { code: 'GitHub', download: 'Download' },
  hero: {
    title: 'See where every message goes',
    text: 'Pulse draws your LocalStack architecture and animates it in real time. You see the path a message took, which queue it’s waiting in and where it failed.',
    download: 'Download Pulse',
    code: 'View the code',
    note: 'Free and open source, for Windows and Linux. The app itself is in Spanish.',
  },
  motion: { pause: 'Pause animation', play: 'Resume animation' },
  stops: [
    {
      title: 'Your architecture draws itself',
      text: 'Pulse asks LocalStack what’s there and draws every resource, already connected. There’s nothing to declare and no code to change.',
      detail: 'SNS, SQS, Lambda, S3, EventBridge and Scheduler',
    },
    {
      title: 'Look inside a queue without touching it',
      text: 'You see how many messages are waiting and what each one carries. Pulse reads them without consuming them, so your code still receives every one.',
    },
    {
      title: 'When something fails, you see where',
      text: 'The Lambda tries three times and the message ends up in the DLQ. The whole path stays in view, next to the function’s logs.',
    },
    {
      title: 'Fix it and send it again',
      text: 'Publish to a topic, send to a queue, invoke a Lambda or upload a file right from the canvas. Then follow the message to the end.',
    },
    {
      title: 'It all stays on your computer',
      text: 'Pulse rejects any address that isn’t local and never connects to AWS. It reads your project folder without changing it.',
      detail:
        'Its only internet connection checks GitHub for new versions, and you can turn it off. The code is open, so you can check for yourself.',
    },
  ],
  get: {
    title: 'Try it with your project',
    text: 'No LocalStack yet? Pulse comes with a simulation, so you can see it working.',
    windows: 'Download for Windows',
    linux: 'Download for Linux',
    note: 'On Linux it’s a .deb package for Debian, Ubuntu and Mint.',
  },
  start: {
    title: 'First steps',
    steps: [
      {
        title: 'Install Pulse',
        text: 'On Windows, open the installer. It isn’t signed yet, so you’ll get a warning about an unrecognised publisher. On Linux, from your downloads folder:',
        code: 'sudo apt install ./Pulse-*-amd64.deb',
      },
      {
        title: 'Start LocalStack',
        text: 'The way you always do, with your architecture in it. Pulse looks for it at localhost:4566. If you use another port, change it in the connection panel («Conexión»).',
      },
      {
        title: 'Open your project',
        text: 'Click «Abrir carpeta…» (“Open folder”) and pick your project’s root. Your architecture appears on the canvas: send a message and watch it go.',
      },
    ],
  },
  footer: {
    license: 'MIT licence',
    author: 'Made by Joel Morera Apaza',
    authorUrl: 'https://joelmorera.dev/en/',
  },
  scene: {
    queued: 'queued',
    attempt: 'attempt',
    send: 'Send',
    computer: 'your computer',
    api: 'Orders',
    stock: 'Inventory',
    body: { order: 'order', total: 'total', card: 'expires' },
    error: 'CardExpired',
  },
};
