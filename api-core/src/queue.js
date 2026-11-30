import amqp from 'amqplib';
import { config } from './config.js';

export const QUEUE_ARGS = {
  'x-dead-letter-exchange': '',
  'x-dead-letter-routing-key': `${config.queue}.dlq`,
};

let channelPromise = null;

async function connect() {
  const conn = await amqp.connect(config.rabbitUrl);
  conn.on('error', err => console.error('RabbitMQ:', err.message));
  conn.on('close', () => {
    channelPromise = null;
  });
  const ch = await conn.createConfirmChannel();
  await ch.assertQueue(`${config.queue}.dlq`, { durable: true });
  await ch.assertQueue(config.queue, { durable: true, arguments: QUEUE_ARGS });
  return ch;
}

async function channel() {
  if (!channelPromise) {
    channelPromise = connect().catch(err => {
      channelPromise = null;
      throw err;
    });
  }
  return channelPromise;
}

export async function publishScan(message) {
  const ch = await channel();
  const body = Buffer.from(JSON.stringify(message));
  await new Promise((resolve, reject) => {
    ch.sendToQueue(config.queue, body, { persistent: true, contentType: 'application/json', messageId: message.scanId },
      err => (err ? reject(err) : resolve()));
  });
}

export async function queueHealth() {
  try {
    const ch = await channel();
    const q = await ch.checkQueue(config.queue);
    return { ok: true, messages: q.messageCount, consumers: q.consumerCount };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function queueStats() {
  try {
    const ch = await channel();
    const [main, dlq] = await Promise.all([ch.checkQueue(config.queue), ch.checkQueue(`${config.queue}.dlq`)]);
    return {
      ok: true,
      queue: config.queue,
      waiting: main.messageCount,
      consumers: main.consumerCount,
      deadLettered: dlq.messageCount,
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
