# ChatGPT-Anmeldung

Das lokale SDK stammt aus dem offiziellen Sign-in with ChatGPT DevKit. Herkunft ist Commit 0a36fefeb913055c8c7a1a29b63d82b96b2e841a von https://github.com/openai/sign-in-with-chatgpt-devkit. Die Packdatei enthält die DevKit-Lizenz und die Lizenzhinweise der Abhängigkeiten. Sie ist für den privaten, nichtkommerziellen Einsatz vorgesehen.

Die lokale Änderung ergänzt StreamResponseOptions um reasoningEffort mit dem Wert medium und fügt bei Angabe reasoning.effort zum Responses-Request hinzu. Die übrigen OAuth-, Verschlüsselungs-, Refresh- und Streamingabläufe stammen aus dem DevKit.

Für einen Neubau den genannten Commit auschecken, die zwei Änderungen aus siwc-medium.patch anwenden und im DevKit-Root npm ci, npm run build -w @siwc/local und npm pack -w @siwc/local ausführen.
