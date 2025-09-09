import 'dotenv/config';
import { MongoClient, ObjectId } from "mongodb";

const database = process.env.DATABASE;
const conn_string = process.env.MONGODB_CONNECTION_STRING;
const clientDB = new MongoClient(conn_string, {
  maxPoolSize: 50,         // Reduced from 100 for better resource management
  minPoolSize: 5,          // Keep some connections ready
  maxConnecting: 10,       // Reasonable connection establishment during spikes
  maxIdleTimeMS: 60000,    // Close idle connections after 1 minute
  waitQueueTimeoutMS: 5000 // Fail fast if connections aren't available
});

/*
sample product document:
{
  "user_id": ObjectId("6510f0c4e1b1c8b4d6f0a1b2"),
  "orders": [
    {
      "product_id": ObjectId("6510f0c4e1b1c8b4d6f0a1b2"),
      "name": "Smartphone",
      "sku": "Galaxy S24",
      "description": "A high-end smartphone with a sleek design and powerful features.",
      "price": 699.99,
      "category": "mobile",
      "status": "active",
      "order": 50,
      "provider": "Samsung",
      "imageUrl": "https://example.com/images/galaxy-s24.jpg",
      "promotions": [
        {
          "type": "percentage",
          "value": 10,
          "startDate": ISODate("2023-09-01T00:00:00Z"),
          "endDate": ISODate("2023-09-15T23:59:59Z")
        }
      ],
      "_id": ObjectId("6510f0c4e1b1c8b4d6f0a1b2"),
      "createdAt": ISODate("2023-10-01T10:00:00Z"),
      "updatedAt": ISODate("2023-10-01T10:00:00Z")
    }
  ]
}
*/

const collectionProducts = clientDB
      .db(database)
      .collection("products");

const collectionOrders = clientDB
      .db(database)
      .collection("orders");

const collectionUser = clientDB
      .db(database)
      .collection('users');

/**
 * 
 * @param {*} event 
 * @param {*} context 
 * @returns 
 */
export const lambdaHandler = async (event, context) => {
  try {
    const user_collection = await collectionUser.findOne({_id: ObjectId(event.crypto)});
    if (!user_collection) {
      return {StatusCode: 404, body: {message: `User with ID ${event.user_id} not found.`}};
    }
    const product_promos = await collectionProducts.find({status: "active"}).toArray();
    const uuid = crypto.randomUUID();

    let in_stock = [];
    let out_of_stock = [];
    for await (const order of event.orders) {
      const prod_index = product_promos.findIndex(p => p._id.toString() === order.product_id.toString());
      if (prod_index !== -1) {
        const product = product_promos[prod_index];

        if (product.stock >= order.count) {
          const result = await queryProducts(product, order);
          if (typeof result === 'string') {
            return {StatusCode: 404, body: {message: result}};
          }
          // Create order record
          const order_record = {
            user_id: ObjectId(event.user_id),
            order_id: uuid,
            product_name: result.name,
            product_sku: result.sku,
            product_description: result.description,
            product_price: result.price,
            product_category: result.category,
            product_provider: result.provider,
            product_imageUrl: result.imageUrl,
            product_id: ObjectId(order.product_id),
            count: order.count,
            total_price: result.price * order.count,
            status: "pending",
            createdAt: new Date(),
            updatedAt: new Date()
          };
          const insertResult = await collectionOrders.insertOne(order_record);
          in_stock.push(order_record);
        } else {
          out_of_stock.push(product);
        }
      }
    }
    return {StatusCode: 200, body: {in_stock: in_stock, out_of_stock: out_of_stock}};
  } catch (err) {
    console.log(`General error. Error: ${err.message}`)
    return {StatusCode: 500, body: {message: err.message}};
  }
};

/**
 * 
 * @param {*} product 
 * @param {*} order 
 * @returns 
 */
async function queryProducts(product, order) {
  const product_collection = await collectionProducts.findOne({_id: ObjectId(product.product_id)});

  if (!product_collection) {
    return (`Product with ID ${product.product_id} not found.`);
  }

  let filter = { _id: ObjectId(product.product_id) };
  await collectionProducts.UpdateOne(filter, 
    { 
      $decrement: { 
        stock: order.count,
      }
    }
  );
  console.log(`Product found: ${JSON.stringify(product_collection)}`);
  return product_collection;
};
