# Lambda de ejemplo: consume pedidos de la cola demo-orders.
# Falla a propósito con los pedidos marcados como "fail" para que acaben en la DLQ
# y Pulse tenga un caso de error que mostrar.
import json


def handler(event, context):
    for record in event.get("Records", []):
        envelope = json.loads(record["body"])
        # Los mensajes llegan desde SNS: el pedido va dentro de "Message".
        order = json.loads(envelope.get("Message", "{}"))
        print(json.dumps({"correlationId": order.get("correlationId"), "event": "OrderProcessed"}))
        if order.get("fail"):
            raise ValueError(f"Pedido {order.get('orderId')} marcado para fallar")
    return {"ok": True}
