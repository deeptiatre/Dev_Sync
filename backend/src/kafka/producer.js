const EventEmitter = require('events');
const { Kafka } = require('kafkajs');

// Local async event bus fallback when KAFKA_BROKERS is not configured
const localEventBus = new EventEmitter();
localEventBus.setMaxListeners(50);

let kafkaProducer = null;
let kafkaEnabled = false;

const getKafkaConfig = () => {
    if (process.env.ENABLE_KAFKA === 'false' || !process.env.KAFKA_BROKERS) return null;
    const brokers = process.env.KAFKA_BROKERS.split(',').map((b) => b.trim()).filter(Boolean);
    if (brokers.length === 0) return null;
    return {
        clientId: process.env.KAFKA_CLIENT_ID || 'devsync-backend',
        brokers
    };
};

const initProducer = async () => {
    const cfg = getKafkaConfig();
    if (!cfg || kafkaProducer) return;

    try {
        const kafka = new Kafka(cfg);
        kafkaProducer = kafka.producer();
        await kafkaProducer.connect();
        kafkaEnabled = true;
        console.log('Kafka producer connected');
    } catch (err) {
        kafkaEnabled = false;
        kafkaProducer = null;
        console.warn('Kafka producer unavailable (using local event bus):', err.message);
    }
};

/**
 * Publish an activity event to Kafka (or local async queue when Kafka isn't running)
 * Supported topics: 'todo.completed', 'todo.assigned', 'file.uploaded', 'chat.mention', 'project.invite'
 */
const publishActivityEvent = async (topic, payload) => {
    if (!topic || !payload) return;

    if (kafkaEnabled && kafkaProducer) {
        try {
            await kafkaProducer.send({
                topic,
                messages: [{ value: JSON.stringify(payload) }]
            });
            return;
        } catch (err) {
            console.warn(`Kafka publish failed on ${topic}, falling back locally:`, err.message);
        }
    }

    // Dispatch asynchronously so producer never blocks HTTP/Socket response path
    setImmediate(() => {
        localEventBus.emit('activity_event', { topic, payload });
    });
};

module.exports = {
    localEventBus,
    getKafkaConfig,
    initProducer,
    publishActivityEvent
};
