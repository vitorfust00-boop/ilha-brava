# Ilha Brava

Jogo de colonização para 2 a 4 pessoas, cada uma no seu celular.

**Jogar:** https://vitorfust00-boop.github.io/ilha-brava/

1. Uma pessoa toca em **Criar sala** e manda o link ou o código.
2. As outras abrem o link e entram.
3. Quem criou a sala começa a partida e deixa a página aberta, porque o jogo roda no aparelho dela.

Também dá para jogar no mesmo celular.

## Para alterar o jogo

O `index.html` é gerado a partir da pasta `src`:

    cd src
    npm install
    npm test
    npm run build

A conexão entre os aparelhos usa [PeerJS](https://peerjs.com) (licença MIT).
