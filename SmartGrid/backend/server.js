require('dotenv').config();

const express = require('express'), { MongoClient, ObjectId } = require('mongodb'), bcrypt = require('bcryptjs'), jwt = require('jsonwebtoken'), path = require('path');

const app = express();

app.use(express.json({
    limit: '100kb'
}));

app.use(express.static(path.join(__dirname, '../frontend')));

let db;

const secret = process.env.JWT_SECRET;

const collections = ['users', 'assets', 'sensor_readings', 'forecasts', 'fault_alerts', 'work_orders', 'inventory', 'consumers', 'bills', 'incidents', 'procurement', 'reports'];

const schemas = {
    assets: ['name', 'type', 'temperature', 'vibration', 'loading'],
    work_orders: ['asset', 'priority', 'assignee', 'status'],
    inventory: ['part', 'quantity', 'reorderLevel'],
    consumers: ['name', 'service'],
    bills: ['consumer', 'period', 'consumption', 'rate', 'status'],
    incidents: ['asset', 'severity', 'status', 'resolution'],
    procurement: ['part', 'quantity', 'vendor', 'status']
};

const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const auth = (req, res, next) => {
    try {

        req.user = jwt.verify((req.headers.authorization || '').split(' ')[1], secret);

        next();

    }
    catch {

        res.sendStatus(401);

    }
};

const write = (req, res, next) => req.user.role === 'viewer' ? res.sendStatus(403) : next();

const admin = (req, res, next) => req.user.role === 'admin' ? next() : res.sendStatus(403);

app.post('/api/login', wrap(async (req, res) => {
    const u = await db.collection('users').findOne({
        username: String(req.body.username)
    });
    if (!u || !await bcrypt.compare(String(req.body.password), u.password))

        return res.sendStatus(401);
    res.json({
        token: jwt.sign({
            username: u.username,
            role: u.role
        }, secret, {
            expiresIn: '2h'
        }),
        role: u.role
    });
}));

app.use('/api', auth);

app.get('/api/live-demand', wrap(async (req, res) => {
    try {
        const response = await fetch(
            'http://127.0.0.1:5001/live-demand',
            {
                method: 'GET',
                signal: AbortSignal.timeout(90000)
            }
        );

        if (!response.ok) {
            return res.status(503).json({
                error: 'Live demand service unavailable'
            });
        }

        const data = await response.json();

        res.json(data);

    } catch (error) {
        console.error('Live demand service:', error.message);

        res.status(503).json({
            error: 'Unable to retrieve live electricity demand'
        });
    }
}));


app.post('/api/users', admin, wrap(async (req, res) => {
    let { username, password, role } = req.body;
    if (typeof username !== 'string' || typeof password !== 'string' || password.length < 8 || !['admin', 'operator', 'viewer'].includes(role))

        return res.sendStatus(400);
    await db.collection('users').insertOne({
        username,
        password: await bcrypt.hash(password, 12),
        role
    });
    res.status(201).json({
        created: true
    });
}));

app.get('/api/data/:name', wrap(async (req, res) => {
    let n = req.params.name;
    if (!collections.includes(n) || n === 'users')

        return res.sendStatus(404);
    res.json(await db.collection(n).find().sort({
        _id: -1
    }).limit(200).toArray());
}));

function clean(n, b) {
    let fields = schemas[n];
    if (!fields)

        throw Error('Unsupported collection');
    let out = {};
    for (let k of fields) {

        let v = b[k];

        if (['temperature', 'vibration', 'loading', 'quantity', 'reorderLevel', 'consumption', 'rate'].includes(k)) {

            v = Number(v);

            if (!Number.isFinite(v) || v < 0)

                throw Error('Invalid ' + k);

        }
        else if (typeof v !== 'string' || !v.trim() || v.length > 250)

            throw Error('Invalid ' + k);

        out[k] = v;

    }
    if (n === 'bills')

        out.amount = out.consumption * out.rate;
    return out;
}

app.post('/api/data/:name', write, wrap(async (req, res) => {
    let n = req.params.name;
    res.json(await db.collection(n).insertOne(clean(n, req.body)));
}));

app.put('/api/data/:name/:id', write, wrap(async (req, res) => {
    let n = req.params.name;
    res.json(await db.collection(n).updateOne({
        _id: new ObjectId(req.params.id)
    }, {
        $set: clean(n, req.body)
    }));
}));

app.delete('/api/data/:name/:id', admin, wrap(async (req, res) => {
    if (!schemas[req.params.name])

        return res.sendStatus(400);
    res.json(await db.collection(req.params.name).deleteOne({
        _id: new ObjectId(req.params.id)
    }));
}));

app.post('/api/simulate', write, wrap(async (req, res) => {
    let assets = await db.collection('assets').find().toArray();
    let reading = {
        power: 235 + Math.random() * 25,
        frequency: 49.97 + Math.random() * .07,
        voltage: 11.5 + Math.random() * .6,
        timestamp: new Date(),
        source: 'synthetic'
    };
    let response = await fetch('http://127.0.0.1:5001/analyze', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            assets,
            ambient: 30
        })
    });
    if (!response.ok)

        throw Error('AI service unavailable');
    let analysis = await response.json();
    await db.collection('sensor_readings').insertOne(reading);
    await db.collection('forecasts').insertOne({
        timestamp: new Date(),
        ...analysis
    });
    if (analysis.alerts.length)

        await db.collection('fault_alerts').insertMany(analysis.alerts.map(a => ({
            ...a,
            timestamp: new Date()
        })));
    res.json({
        reading,
        ...analysis,
        assets
    });
}));

app.post('/api/ack/:id', write, wrap(async (req, res) => {
    await db.collection('fault_alerts').updateOne({
        _id: new ObjectId(req.params.id)
    }, {
        $set: {
            status: 'Acknowledged'
        }
    });
    res.sendStatus(204);
}));

app.post('/api/report', write, wrap(async (req, res) => {
    let counts = {};
    for (let n of collections.filter(x => x !== 'users'))

        counts[n] = await db.collection(n).countDocuments();
    let report = {
        category: 'Operational summary',
        timestamp: new Date(),
        counts
    };
    await db.collection('reports').insertOne(report);
    res.json(report);
}));

app.use((err, req, res, next) => {
    console.error(err.message);
    res.status(400).json({
        error: err.message
    });
});

(async () => {
    if (!secret || secret.length < 32 || !process.env.ADMIN_PASSWORD)

        throw Error('Configure .env first');
    let client = await new MongoClient(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017').connect();
    db = client.db('smart_grid');
    for (let n of collections)

        if (!(await db.listCollections({
            name: n
        }).hasNext()))

            await db.createCollection(n);
    await db.collection('users').createIndex({
        username: 1
    }, {
        unique: true
    });
    if (!await db.collection('users').findOne({
        username: 'admin'
    }))

        await db.collection('users').insertOne({
            username: 'admin',
            password: await bcrypt.hash(process.env.ADMIN_PASSWORD, 12),
            role: 'admin'
        });
    if (!await db.collection('assets').countDocuments())

        await db.collection('assets').insertMany([{
            name: 'Transformer T1',
            type: 'Transformer',
            temperature: 92,
            vibration: 4,
            loading: 90
        }, {
            name: 'Feeder L2',
            type: 'Feeder',
            temperature: 55,
            vibration: 3,
            loading: 70
        }, {
            name: 'Substation S1',
            type: 'Substation',
            temperature: 60,
            vibration: 2,
            loading: 80
        }, {
            name: 'Meter M1',
            type: 'Smart meter',
            temperature: 40,
            vibration: 1,
            loading: 45
        }]);
    app.listen(3000, '127.0.0.1', () => console.log('http://localhost:3000'));
})().catch(e => {
    console.error(e);
    process.exit(1);
});
