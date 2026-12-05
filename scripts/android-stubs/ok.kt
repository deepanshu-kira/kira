package okhttp3
import java.util.concurrent.TimeUnit
class Response { val code: Int = 0 }
class Request private constructor() {
    class Builder { fun url(u: String): Builder = this; fun build(): Request = Request() }
}
interface WebSocket { fun send(text: String): Boolean; fun close(code: Int, reason: String?): Boolean; fun cancel() }
abstract class WebSocketListener {
    open fun onOpen(webSocket: WebSocket, response: Response) {}
    open fun onMessage(webSocket: WebSocket, text: String) {}
    open fun onMessage(webSocket: WebSocket, bytes: okio.ByteString) {}
    open fun onClosing(webSocket: WebSocket, code: Int, reason: String) {}
    open fun onClosed(webSocket: WebSocket, code: Int, reason: String) {}
    open fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {}
}
class OkHttpClient {
    fun newWebSocket(r: Request, l: WebSocketListener): WebSocket = throw NotImplementedError()
    class Builder {
        fun readTimeout(t: Long, u: TimeUnit): Builder = this
        fun pingInterval(t: Long, u: TimeUnit): Builder = this
        fun build(): OkHttpClient = OkHttpClient()
    }
}
