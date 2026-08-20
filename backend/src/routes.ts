import { Router } from 'express';
import { authRouter } from './modules/auth/auth.routes';
import { productsRouter } from './modules/products/products.routes';
import { ordersRouter } from './modules/orders/orders.routes';
import { inventoryRouter } from './modules/inventory/inventory.routes';
import { agentRouter } from './agent/agent.routes';

export const apiRouter = Router();

apiRouter.use('/auth', authRouter);
apiRouter.use('/products', productsRouter);
apiRouter.use('/orders', ordersRouter);
apiRouter.use('/inventory', inventoryRouter);
apiRouter.use('/agent', agentRouter);

/** Lists the mounted surface — handy when exploring the API by hand. */
apiRouter.get('/', (_req, res) => {
  res.json({
    name: 'SmartCart API',
    version: '1.0.0',
    endpoints: {
      auth: '/api/auth',
      products: '/api/products',
      orders: '/api/orders',
      inventory: '/api/inventory',
      agent: '/api/agent',
    },
    docs: 'https://github.com/Rani8982/smartcart/blob/main/docs/API.md',
  });
});
