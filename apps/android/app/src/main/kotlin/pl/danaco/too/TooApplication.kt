package pl.danaco.too

import android.app.Application

class TooApplication : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        pl.danaco.too.tekst.Teksty.wczytaj(this)
        container = AppContainer(this)
    }
}
